const { User } = require('../models/User');
const AppError = require('../utils/AppError');
const { signToken } = require('../utils/jwt');

function buildAuthPayload(user) {
  return {
    id: user._id.toString(),
    role: user.role,
  };
}

/**
 * Register a new customer account (always enforces customer role).
 * @param {{ name: string, email: string, password: string }} input
 */
async function registerCustomer({ name, email, password }) {
  const existing = await User.findOne({ email }).lean();
  if (existing) {
    throw new AppError('Email is already registered.', 409);
  }

  const user = await User.create({
    name,
    email,
    password,
    role: 'customer',
  });

  const token = signToken(buildAuthPayload(user));
  return {
    user: user.toJSON(),
    token,
  };
}

/**
 * Authenticate a user by email and password and issue a signed JWT.
 * @param {{ email: string, password: string }} input
 */
async function loginUser({ email, password }) {
  const user = await User.findOne({ email }).select('+password');
  if (!user) {
    throw new AppError('Invalid email or password.', 401);
  }

  const isPasswordValid = await user.comparePassword(password);
  if (!isPasswordValid) {
    throw new AppError('Invalid email or password.', 401);
  }

  const token = signToken(buildAuthPayload(user));
  return {
    user: user.toJSON(),
    token,
  };
}

module.exports = {
  registerCustomer,
  loginUser,
};
