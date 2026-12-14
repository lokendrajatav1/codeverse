const { rateLimit } = require('express-rate-limit');
const env = require('../config/env');

/**
 * Rate limiter protecting authentication endpoints against brute-force attempts.
 */
const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.nodeEnv === 'test' ? 1000 : 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication attempts. Please try again after 15 minutes.',
  },
});

module.exports = {
  authRateLimiter,
};
