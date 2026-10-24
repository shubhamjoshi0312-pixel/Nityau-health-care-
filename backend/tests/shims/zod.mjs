import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const zod = require('/usr/local/lib/node_modules/firebase-tools/node_modules/zod/index.cjs');

export const z = zod.z || zod.default || zod;
export const ZodError = zod.ZodError;
export default z;
