const mongoose = require('mongoose');
const { User } = require('../models/User');
const AppError = require('../utils/AppError');
const { verifyToken } = require('../utils/jwt');

/**
 * Extract a Bearer token from an Authorization header value.
 * @param {string | undefined} headerValue
 * @returns {string | null}
 */
function extractBearerToken(headerValue) {
  if (!headerValue || typeof headerValue !== 'string') {
    return null;
  }
  const match = headerValue.trim().match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/**
 * Require a valid Bearer JWT, verify user existence in MongoDB, and attach req.user.
 */
async function authenticateToken(req, _res, next) {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    return next(new AppError('Authentication required. Missing Bearer token.', 401));
  }

  let decoded;
  try {
    decoded = verifyToken(token);
  } catch (err) {
    const message = err.name === 'TokenExpiredError' ? 'Token expired.' : 'Invalid token.';
    return next(new AppError(message, 401));
  }

  const userId = decoded.id || decoded.sub;
  if (!userId || !mongoose.isValidObjectId(userId)) {
    return next(new AppError('Invalid token.', 401));
  }

  const user = await User.findById(userId).select('-__v').lean();
  if (!user) {
    return next(new AppError('User belonging to this token no longer exists.', 401));
  }

  req.user = user;
  return next();
}

/**
 * Attach req.user when a valid Bearer JWT is provided; otherwise continue anonymously.
 */
async function optionalAuth(req, _res, next) {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    return next();
  }

  let decoded;
  try {
    decoded = verifyToken(token);
  } catch (_err) {
    // Ignore invalid optional tokens so public endpoints remain accessible.
    return next();
  }

  const userId = decoded.id || decoded.sub;
  if (userId && mongoose.isValidObjectId(userId)) {
    const user = await User.findById(userId).select('-__v').lean();
    if (user) {
      req.user = user;
    }
  }

  return next();
}

/**
 * Restrict route access to authenticated users matching one of the allowed roles.
 * @param {...string} roles
 */
function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401));
    }
    if (!roles.includes(req.user.role)) {
      return next(new AppError('Forbidden. Insufficient permissions.', 403));
    }
    return next();
  };
}

module.exports = {
  extractBearerToken,
  authenticateToken,
  optionalAuth,
  requireRole,
};
