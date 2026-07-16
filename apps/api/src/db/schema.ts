import { boolean, integer, jsonb, pgEnum, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';

export const challengeKind = pgEnum('challenge_kind', ['enroll', 'login']);
export const challengeStatus = pgEnum('challenge_status', ['pending', 'processing', 'consumed', 'expired', 'failed']);

export const employees = pgTable('employees', {
  id: uuid('id').primaryKey().defaultRandom(),
  employeeCode: varchar('employee_code', { length: 64 }).notNull().unique(),
  displayName: varchar('display_name', { length: 160 }).notNull(),
  active: boolean('active').notNull().default(true),
  biometricCiphertext: text('biometric_ciphertext'),
  biometricIv: text('biometric_iv'),
  biometricTag: text('biometric_tag'),
  biometricVersion: integer('biometric_version').notNull().default(1),
  enrolledAt: timestamp('enrolled_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const challenges = pgTable('challenges', {
  id: uuid('id').primaryKey().defaultRandom(),
  employeeId: uuid('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
  kind: challengeKind('kind').notNull(),
  actions: jsonb('actions').$type<string[]>().notNull(),
  nonceHash: text('nonce_hash').notNull(),
  status: challengeStatus('status').notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
});

export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  employeeId: uuid('employee_id').references(() => employees.id, { onDelete: 'set null' }),
  event: varchar('event', { length: 64 }).notNull(),
  success: boolean('success').notNull(),
  reason: varchar('reason', { length: 160 }),
  ipHash: text('ip_hash'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
