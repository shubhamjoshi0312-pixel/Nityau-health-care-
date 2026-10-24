import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..');
const tsconfigBuildPath = path.join(backendRoot, 'tsconfig.build.json');
const prismaSchemaPath = path.join(backendRoot, 'prisma', 'schema.prisma');

const config = JSON.parse(fs.readFileSync(tsconfigBuildPath, 'utf8'));
const outDir = path.resolve(backendRoot, config.compilerOptions?.outDir || './dist');

const localPrisma = path.join(backendRoot, 'node_modules', '.bin', 'prisma');
if (!fs.existsSync(localPrisma)) {
  console.error(
    'Build Error: Prisma CLI (node_modules/.bin/prisma) not found. Run "npm ci" in backend/ before building.'
  );
  process.exit(1);
}

const localTsc = path.join(backendRoot, 'node_modules', '.bin', 'tsc');
if (!fs.existsSync(localTsc)) {
  console.error(
    'Build Error: TypeScript compiler (node_modules/.bin/tsc) not found. Ensure devDependencies are installed ("npm ci --include=dev") before running the build.'
  );
  process.exit(1);
}

const prismaResult = spawnSync(localPrisma, ['generate', '--schema', prismaSchemaPath], {
  cwd: backendRoot,
  stdio: 'inherit',
});
if (prismaResult.status !== 0) {
  process.exit(prismaResult.status ?? 1);
}

fs.rmSync(outDir, { recursive: true, force: true });

const tscResult = spawnSync(localTsc, ['-p', tsconfigBuildPath], {
  cwd: backendRoot,
  stdio: 'inherit',
});
if (tscResult.status !== 0) {
  process.exit(tscResult.status ?? 1);
}

console.log(`Successfully generated Prisma Client and compiled TypeScript -> ${path.relative(backendRoot, outDir)}`);
