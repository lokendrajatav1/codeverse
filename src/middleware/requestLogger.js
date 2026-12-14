const env = require('../config/env');
const logger = require('../utils/logger');

/**
 * Log completed HTTP requests with status code and response time in milliseconds.
 */
function requestLogger(req, res, next) {
  if (env.nodeEnv === 'test') {
    return next();
  }

  const startNs = process.hrtime.bigint();

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
    logger.info(`${req.method} ${req.originalUrl}`, {
      statusCode: res.statusCode,
      durationMs: Number(durationMs.toFixed(2)),
    });
  });

  return next();
}

module.exports = requestLogger;
