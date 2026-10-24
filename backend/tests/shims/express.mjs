import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const express = require('/usr/local/lib/node_modules/firebase-tools/node_modules/express/index.js');

export default express;
export const Router = express.Router;
export const json = express.json;
export const urlencoded = express.urlencoded;
// Value bindings for TypeScript interface imports when running under --experimental-transform-types
export const Request = {};
export const Response = {};
export const NextFunction = {};
export const Express = {};
