const jwt = require('jsonwebtoken');
const env = require('../config/env');

/**
 * Sign a JWT with default secret and expiration from env.
 * @param {object} payload
 * @param {import('jsonwebtoken').SignOptions} [options]
 * @returns {string}
 */
function signToken(payload, options = {}) {
  return jwt.sign(payload, env.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: env.jwtExpiresIn,
    ...options,
  });
}

/**
 * Verify and decode a JWT.
 * @param {string} token
 * @returns {object | string}
 */
function verifyToken(token) {
  return jwt.verify(token, env.jwtSecret, {
    algorithms: ['HS256'],
  });
}

module.exports = {
  signToken,
  verifyToken,
};
