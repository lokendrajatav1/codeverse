const authService = require('../services/auth.service');
const { sendSuccess } = require('../utils/apiResponse');

async function register(req, res) {
  const result = await authService.registerCustomer(req.validated.body);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Customer registered successfully',
    data: result,
  });
}

async function login(req, res) {
  const result = await authService.loginUser(req.validated.body);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Login successful',
    data: result,
  });
}

async function getMe(req, res) {
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Profile fetched successfully',
    data: { user: req.user },
  });
}

module.exports = {
  register,
  login,
  getMe,
};
