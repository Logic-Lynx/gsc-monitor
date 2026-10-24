// Generates a stable extension key so the unpacked extension always gets the
// same ID (needed for the Chrome Extension OAuth client). Run once; commit
// keys/extension-key.json, never commit keys/private-key.pem.
import { generateKeyPairSync, createHash } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';

const out = new URL('../keys/extension-key.json', import.meta.url);
if (existsSync(out) && !process.argv.includes('--force')) {
  console.error('keys/extension-key.json already exists. Use --force to replace it (this changes the extension ID).');
  process.exit(1);
}

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const der = publicKey.export({ type: 'spki', format: 'der' });
const key = der.toString('base64');
const id = createHash('sha256')
  .update(der)
  .digest('hex')
  .slice(0, 32)
  .split('')
  .map((c) => String.fromCharCode(97 + parseInt(c, 16)))
  .join('');

writeFileSync(out, JSON.stringify({ id, key }, null, 2) + '\n');
writeFileSync(new URL('../keys/private-key.pem', import.meta.url), privateKey.export({ type: 'pkcs8', format: 'pem' }));
console.log(`Extension ID: ${id}`);
