import { createRequire } from 'node:module';

const require = createRequire(new URL('../../package.json', import.meta.url));
const jwt = require('jsonwebtoken');

export default jwt;
export const sign = jwt.sign;
export const verify = jwt.verify;
export const decode = jwt.decode;
export const TokenExpiredError = jwt.TokenExpiredError;
export const JsonWebTokenError = jwt.JsonWebTokenError;
export const SignOptions = {};
