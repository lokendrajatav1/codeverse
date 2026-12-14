const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

function requireEnv(name) {
  const value = process.env[name];
  if (!value || !String(value).trim()) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return String(value).trim();
}

function parsePort(rawPort) {
  const trimmed = rawPort === undefined ? '' : String(rawPort).trim();
  const value = trimmed || '5050';
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT value: "${rawPort}". Must be an integer between 1 and 65535.`);
  }
  return port;
}

function parseCorsOrigin(rawOrigin) {
  if (!rawOrigin || rawOrigin.trim() === '*') {
    return '*';
  }
  const origins = rawOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return origins.length === 1 ? origins[0] : origins;
}

const nodeEnv = process.env.NODE_ENV?.trim() || 'development';
const jwtSecret = requireEnv('JWT_SECRET');
const mongoUri = requireEnv('MONGO_URI');

if (
  nodeEnv === 'production' &&
  (jwtSecret.length < 32 || jwtSecret === 'replace_with_a_long_random_secret')
) {
  throw new Error('JWT_SECRET must be a strong non-placeholder secret (at least 32 chars) in production.');
}

const env = Object.freeze({
  port: parsePort(process.env.PORT),
  nodeEnv,
  isDev: nodeEnv === 'development',
  mongoUri,
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN?.trim() || '1d',
  corsOrigin: parseCorsOrigin(process.env.CORS_ORIGIN),
});

module.exports = env;
