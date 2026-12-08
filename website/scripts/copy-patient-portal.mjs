import { cp, mkdir, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const websiteDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceDir = path.join(websiteDir, 'patient');
const targetDir = path.join(websiteDir, 'dist', 'patient');
const requiredFiles = ['index.html', 'portal.html', 'portal.js', 'api-config.js', 'assets'];

for (const entry of requiredFiles) {
  await access(path.join(sourceDir, entry));
}

await mkdir(targetDir, { recursive: true });
for (const entry of requiredFiles) {
  await cp(path.join(sourceDir, entry), path.join(targetDir, entry), { recursive: true, force: true });
}

console.log('Patient portal published to website/dist/patient (API remains fail-closed until configured).');
