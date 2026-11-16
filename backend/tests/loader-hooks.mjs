import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const generatedPrismaIndex = path.resolve(
  __dirname,
  '..',
  'node_modules',
  '.prisma',
  'client',
  'index.js'
);

export async function resolve(specifier, context, nextResolve) {
  if (specifier === '@prisma/client') {
    if (fs.existsSync(generatedPrismaIndex)) {
      return nextResolve(specifier, context);
    }
    return {
      shortCircuit: true,
      url: pathToFileURL(path.join(__dirname, 'shims', 'prisma-client.mjs')).href,
    };
  }
  if (specifier === 'supertest') {
    return {
      shortCircuit: true,
      url: pathToFileURL(path.join(__dirname, 'shims', 'supertest.mjs')).href,
    };
  }
  if (specifier === 'express') {
    return {
      shortCircuit: true,
      url: pathToFileURL(path.join(__dirname, 'shims', 'express.mjs')).href,
    };
  }
  if (specifier === 'jsonwebtoken') {
    return {
      shortCircuit: true,
      url: pathToFileURL(path.join(__dirname, 'shims', 'jsonwebtoken.mjs')).href,
    };
  }
  if (specifier === 'zod') {
    return {
      shortCircuit: true,
      url: pathToFileURL(path.join(__dirname, 'shims', 'zod.mjs')).href,
    };
  }

  // Rewrite relative .js imports to .ts when the .ts file exists
  if (
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    specifier.endsWith('.js') &&
    context.parentURL
  ) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const tsCandidate = path.resolve(parentDir, specifier.slice(0, -3) + '.ts');
    if (fs.existsSync(tsCandidate)) {
      return {
        shortCircuit: true,
        url: pathToFileURL(tsCandidate).href,
      };
    }
  }

  return nextResolve(specifier, context);
}
