const os = require('os');
const mongoose = require('mongoose');
const env = require('./env');
const logger = require('../utils/logger');

const READY_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

let listenersAttached = false;

function attachConnectionListeners() {
  if (listenersAttached) {
    return;
  }
  listenersAttached = true;

  mongoose.connection.on('error', (err) => {
    logger.error('MongoDB connection error', { message: err.message });
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected');
  });
}

/**
 * Connect to MongoDB using Mongoose with fast server selection timeout.
 * @param {string} [uri]
 * @returns {Promise<typeof mongoose>}
 */
async function connectDB(uri = env.mongoUri) {
  attachConnectionListeners();

  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  const conn = await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
    runtimeAdapters: { os },
  });

  logger.info('MongoDB connected', {
    host: conn.connection.host,
    database: conn.connection.name,
  });

  return conn;
}

/**
 * Close the active MongoDB connection gracefully.
 * @returns {Promise<void>}
 */
async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

/**
 * Return the human-readable Mongoose connection state.
 * @returns {string}
 */
function getDbStatus() {
  return READY_STATES[mongoose.connection.readyState] || 'unknown';
}

module.exports = {
  connectDB,
  disconnectDB,
  getDbStatus,
};
