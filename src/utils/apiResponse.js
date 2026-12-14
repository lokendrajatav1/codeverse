/**
 * Send a consistent JSON success response across all endpoints.
 * @param {import('express').Response} res
 * @param {{ statusCode?: number, message?: string, data?: unknown, meta?: Record<string, unknown> | null }} [options]
 */
function sendSuccess(res, { statusCode = 200, message = 'Success', data = null, meta = null } = {}) {
  const payload = {
    success: true,
    message,
    data,
  };

  if (meta) {
    payload.meta = meta;
  }

  return res.status(statusCode).json(payload);
}

module.exports = {
  sendSuccess,
};
