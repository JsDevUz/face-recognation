import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

if (existsSync('.env')) {
  console.log('.env already exists; no changes made.');
  process.exit(0);
}

const env = readFileSync('.env.example', 'utf8')
  .replace('replace-with-at-least-32-random-characters', randomBytes(32).toString('base64url'))
  .replace('replace-with-a-long-random-admin-key', randomBytes(32).toString('base64url'))
  .replace('replace-with-64-hex-characters', randomBytes(32).toString('hex'));

writeFileSync('.env', env, { mode: 0o600, flag: 'wx' });
console.log('Created .env with random local secrets. Keep ADMIN_API_KEY private.');
