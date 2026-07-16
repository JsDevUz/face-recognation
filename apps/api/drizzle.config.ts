import { defineConfig } from 'drizzle-kit';
import { loadEnvFile } from 'node:process';

try {
  loadEnvFile('../../.env');
} catch {
  // CI can provide DATABASE_URL directly.
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: { url: process.env.DATABASE_URL! },
});
