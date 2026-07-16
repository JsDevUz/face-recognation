import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';

@Injectable()
export class CryptoService {
  private readonly key: Buffer;
  constructor(private readonly config: ConfigService) {
    this.key = Buffer.from(config.get<string>('BIOMETRIC_ENCRYPTION_KEY') ?? '', 'hex');
    if (this.key.length !== 32) throw new InternalServerErrorException('BIOMETRIC_ENCRYPTION_KEY must be 64 hex chars');
  }

  nonce() { return randomBytes(32).toString('base64url'); }
  hash(value: string) { return createHash('sha256').update(value).digest('hex'); }
  ipHash(ip: string) { return createHmac('sha256', this.config.getOrThrow('JWT_SECRET')).update(ip).digest('hex'); }

  encrypt(vector: number[]) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(vector)), cipher.final()]);
    return { ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') };
  }

  decrypt(payload: { ciphertext: string; iv: string; tag: string }): number[] {
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(payload.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(payload.tag, 'base64'));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(payload.ciphertext, 'base64')), decipher.final()]).toString()) as number[];
  }
}
