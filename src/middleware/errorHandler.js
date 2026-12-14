const env = require('../config/env');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

/**
 * Handle unmatched routes by forwarding a 404 AppError.
 */
function notFound(req, _res, next) {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
}

function normalizeError(err) {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return new AppError('Invalid JSON request body.', 400);
  }

  if (err.name === 'CastError') {
    return new AppError(`Invalid ${err.path}: ${err.value}`, 400);
  }

  if (err.name === 'ValidationError') {
    const details = Object.values(err.errors).map((item) => ({
      field: item.path,
      message: item.message,
    }));
    const message = details.map((item) => item.message).join(', ');
    return new AppError(message, 400, details);
  }

  if (err.code === 11000) {
    const keyValue = err.keyValue || err.errorResponse?.keyValue || {};
    const duplicateField = Object.keys(keyValue)[0] || 'field';
    return new AppError(`Duplicate value for ${duplicateField}.`, 409);
  }

  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    const message = err.name === 'TokenExpiredError' ? 'Token expired.' : 'Invalid token.';
    return new AppError(message, 401);
  }

  return err;
}

/**
 * Normalize application, Express, Mongoose, and JWT errors into consistent JSON responses.
 */
function errorHandler(err, req, res, _next) {
  const normalized = normalizeError(err);
  const statusCode = normalized.statusCode || normalized.status || 500;
  const internalMessage = normalized.message || 'Internal Server Error';
  const publicMessage =
    !env.isDev && statusCode >= 500 && !normalized.isOperational
      ? 'Internal Server Error'
      : internalMessage;

  if (statusCode >= 500) {
    logger.error('Unhandled server error', {
      method: req.method,
      path: req.originalUrl,
      statusCode,
      message: internalMessage,
      stack: normalized.stack,
    });
  }

  const response = {
    success: false,
    message: publicMessage,
  };

  if (normalized.details) {
    response.details = normalized.details;
  }

  if (env.isDev && statusCode >= 500) {
    response.stack = normalized.stack;
  }

  res.status(statusCode).json(response);
}

module.exports = {
  notFound,
  errorHandler,
};
