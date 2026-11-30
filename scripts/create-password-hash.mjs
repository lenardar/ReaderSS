import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const password = readFileSync(0, 'utf8').trim();
if (!password) {
  console.error('请通过 stdin 提供密码，例如：printf %s "your-password" | npm run password:hash');
  process.exit(1);
}

const iterations = 210_000;
const salt = randomBytes(16);
const hash = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
console.log(`pbkdf2-sha256:${iterations}:${salt.toString('base64url')}:${hash.toString('base64url')}`);
