import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { and, eq, gt, sql } from 'drizzle-orm';
import { timingSafeEqual, randomInt } from 'node:crypto';
import { DB, Database } from '../db/database.module';
import { auditLogs, challenges, employees } from '../db/schema';
import { CryptoService } from './crypto.service';
import { ACTIONS, CreateChallengeDto, CreateEmployeeDto, FaceAction, VerifyChallengeDto } from './dto';
import { VisionService } from './vision.service';

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly config: ConfigService,
    private readonly crypto: CryptoService,
    private readonly vision: VisionService,
    private readonly jwt: JwtService,
  ) {}

  async createEmployee(dto: CreateEmployeeDto) {
    try {
      const [employee] = await this.db.insert(employees).values({
        employeeCode: dto.employeeCode.toUpperCase(),
        displayName: dto.displayName.trim(),
      }).returning({ id: employees.id, employeeCode: employees.employeeCode, displayName: employees.displayName });
      return employee;
    } catch (error) {
      const dbError = error as { code?: string; cause?: { code?: string } };
      if (dbError.code === '23505' || dbError.cause?.code === '23505') throw new ConflictException('Employee code already exists');
      throw error;
    }
  }

  async createChallenge(dto: CreateChallengeDto, adminKey?: string) {
    if (dto.kind === 'enroll' && !this.isAdmin(adminKey)) throw new ForbiddenException('Enrollment requires admin approval');
    const [employee] = await this.db.select().from(employees).where(and(
      eq(employees.employeeCode, dto.employeeCode.toUpperCase()), eq(employees.active, true),
    )).limit(1);
    if (!employee) throw new NotFoundException('Employee not found');
    if (dto.kind === 'login' && !employee.biometricCiphertext) throw new BadRequestException('Employee is not enrolled');

    const nonce = this.crypto.nonce();
    const ttl = Number(this.config.get('CHALLENGE_TTL_SECONDS') ?? 90);
    const actions = this.randomActions(dto.kind === 'enroll' ? 4 : 3);
    const [challenge] = await this.db.insert(challenges).values({
      employeeId: employee.id,
      kind: dto.kind,
      actions,
      nonceHash: this.crypto.hash(nonce),
      expiresAt: new Date(Date.now() + ttl * 1000),
    }).returning({ id: challenges.id, expiresAt: challenges.expiresAt });
    return { challengeId: challenge.id, nonce, actions, expiresAt: challenge.expiresAt };
  }

  async verify(dto: VerifyChallengeDto, ip: string) {
    const now = new Date();
    const [challenge] = await this.db.update(challenges).set({
      status: 'processing', attempts: sql`${challenges.attempts} + 1`,
    }).where(and(
      eq(challenges.id, dto.challengeId),
      eq(challenges.status, 'pending'),
      gt(challenges.expiresAt, now),
      eq(challenges.nonceHash, this.crypto.hash(dto.nonce)),
    )).returning();

    if (!challenge) throw new UnauthorizedException('Challenge invalid, expired, or already used');
    const expected = challenge.actions as FaceAction[];
    if (dto.steps.length !== expected.length || dto.steps.some((step, i) => step.action !== expected[i])) {
      return this.fail(challenge.id, challenge.employeeId, ip, 'challenge_order_invalid');
    }

    try {
      const results = [];
      for (const step of dto.steps) results.push(await this.vision.analyze(step.action, step.frames));
      const rejected = results.find((result) => !result.passed || !result.isReal || result.quality < 0.45 || result.realScore < 0.70);
      if (rejected) return this.fail(challenge.id, challenge.employeeId, ip, rejected.reason ?? 'liveness_or_quality_failed');

      const probe = this.average(results.map((r) => r.embedding));
      const [employee] = await this.db.select().from(employees).where(eq(employees.id, challenge.employeeId)).limit(1);
      if (!employee || !employee.active) return this.fail(challenge.id, challenge.employeeId, ip, 'employee_inactive');

      if (challenge.kind === 'enroll') {
        const encrypted = this.crypto.encrypt(probe);
        await this.db.transaction(async (tx) => {
          await tx.update(employees).set({
            biometricCiphertext: encrypted.ciphertext,
            biometricIv: encrypted.iv,
            biometricTag: encrypted.tag,
            enrolledAt: now,
          }).where(eq(employees.id, employee.id));
          await tx.update(challenges).set({ status: 'consumed', consumedAt: now }).where(eq(challenges.id, challenge.id));
          await tx.insert(auditLogs).values({ employeeId: employee.id, event: 'biometric_enrolled', success: true, ipHash: this.crypto.ipHash(ip) });
        });
        return { ok: true, enrolled: true };
      }

      if (!employee.biometricCiphertext || !employee.biometricIv || !employee.biometricTag) {
        return this.fail(challenge.id, employee.id, ip, 'template_missing');
      }
      const reference = this.crypto.decrypt({ ciphertext: employee.biometricCiphertext, iv: employee.biometricIv, tag: employee.biometricTag });
      const distance = this.cosineDistance(reference, probe);
      const threshold = Number(this.config.get('FACE_MATCH_THRESHOLD') ?? 0.48);
      if (distance > threshold) return this.fail(challenge.id, employee.id, ip, 'face_mismatch', { distance });

      await this.db.transaction(async (tx) => {
        await tx.update(challenges).set({ status: 'consumed', consumedAt: now }).where(eq(challenges.id, challenge.id));
        await tx.insert(auditLogs).values({ employeeId: employee.id, event: 'login', success: true, ipHash: this.crypto.ipHash(ip), metadata: { distance } });
      });
      return {
        ok: true,
        accessToken: await this.jwt.signAsync({ sub: employee.id, employeeCode: employee.employeeCode }),
        employee: { id: employee.id, employeeCode: employee.employeeCode, displayName: employee.displayName },
      };
    } catch (error) {
      await this.db.update(challenges).set({ status: 'failed' }).where(eq(challenges.id, challenge.id));
      throw error;
    }
  }

  private async fail(challengeId: string, employeeId: string, ip: string, reason: string, metadata?: Record<string, unknown>): Promise<never> {
    await this.db.transaction(async (tx) => {
      await tx.update(challenges).set({ status: 'failed' }).where(eq(challenges.id, challengeId));
      await tx.insert(auditLogs).values({ employeeId, event: 'biometric_attempt', success: false, reason, ipHash: this.crypto.ipHash(ip), metadata });
    });
    throw new UnauthorizedException('Face verification failed');
  }

  private randomActions(count: number): FaceAction[] {
    const pool = [...ACTIONS];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, count);
  }

  private isAdmin(actual?: string) {
    const expected = this.config.get<string>('ADMIN_API_KEY');
    if (!actual || !expected) return false;
    const a = Buffer.from(actual); const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private average(vectors: number[][]): number[] {
    const length = vectors[0]?.length ?? 0;
    if (!length || vectors.some((v) => v.length !== length)) throw new BadRequestException('Inconsistent face embedding');
    const mean = Array.from({ length }, (_, i) => vectors.reduce((sum, v) => sum + v[i], 0) / vectors.length);
    const norm = Math.hypot(...mean) || 1;
    return mean.map((value) => value / norm);
  }

  private cosineDistance(a: number[], b: number[]) {
    if (a.length !== b.length) return 1;
    const dot = a.reduce((sum, value, i) => sum + value * b[i], 0);
    return 1 - dot / ((Math.hypot(...a) || 1) * (Math.hypot(...b) || 1));
  }
}
