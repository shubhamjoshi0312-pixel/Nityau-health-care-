import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const jwt = require('/usr/local/lib/node_modules/firebase-tools/node_modules/jsonwebtoken/index.js');

export default jwt;
export const sign = jwt.sign;
export const verify = jwt.verify;
export const decode = jwt.decode;
export const TokenExpiredError = jwt.TokenExpiredError;
export const JsonWebTokenError = jwt.JsonWebTokenError;
export const SignOptions = {};
