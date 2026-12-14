const http = require('http');
const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const createApp = require('./app');
const logger = require('./utils/logger');

let isShuttingDown = false;

async function startServer() {
  await connectDB();

  const app = createApp();
  const server = http.createServer(app);

  server.on('error', (err) => {
    logger.error('HTTP server error', { message: err.message, code: err.code });
    shutdown('serverError', 1);
  });

  server.listen(env.port, () => {
    logger.info('Server listening', {
      url: `http://localhost:${env.port}`,
      environment: env.nodeEnv,
    });
  });

  const shutdown = async (signal, exitCode = 0) => {
    if (isShuttingDown) {
      return;
    }
    isShuttingDown = true;
    logger.info('Graceful shutdown started', { signal });

    const forceTimer = setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 5000);
    forceTimer.unref();

    server.closeIdleConnections?.();
    server.close(async () => {
      try {
        await disconnectDB();
        logger.info('Server and database closed cleanly');
        process.exit(exitCode);
      } catch (err) {
        logger.error('Error during database disconnect', { message: err.message });
        process.exit(1);
      }
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT', 0));
  process.on('SIGTERM', () => shutdown('SIGTERM', 0));

  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled Promise rejection', {
      reason: reason instanceof Error ? reason.message : String(reason),
    });
    shutdown('unhandledRejection', 1);
  });

  process.on('uncaughtException', (err) => {
    logger.error('Uncaught exception', { message: err.message, stack: err.stack });
    shutdown('uncaughtException', 1);
  });
}

startServer().catch((err) => {
  logger.error('Failed to start server', { message: err.message, stack: err.stack });
  process.exit(1);
});
