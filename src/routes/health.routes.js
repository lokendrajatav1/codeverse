const express = require('express');
const { getDbStatus } = require('../config/db');
const { sendSuccess } = require('../utils/apiResponse');

const router = express.Router();

router.get('/', (_req, res) => {
  sendSuccess(res, {
    message: 'Service healthy',
    data: {
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
      database: getDbStatus(),
      timestamp: new Date().toISOString(),
    },
  });
});

module.exports = router;
