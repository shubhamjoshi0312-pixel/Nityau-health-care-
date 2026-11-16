import { createRequire } from 'node:module';

const require = createRequire(new URL('../../package.json', import.meta.url));
const zod = require('zod');

export const z = zod.z || zod.default || zod;
export const ZodError = zod.ZodError;
export default z;
