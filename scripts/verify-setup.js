const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { connectDB, disconnectDB, getDbStatus } = require('../src/config/db');
const createApp = require('../src/app');

async function verify() {
  await connectDB();
  assert.strictEqual(getDbStatus(), 'connected');

  const ping = await mongoose.connection.db.admin().ping();
  assert.strictEqual(ping.ok, 1);

  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.strictEqual(res.status, 200);
    const json = await res.json();
    assert.strictEqual(json.success, true);
    assert.strictEqual(json.data.database, 'connected');
    console.log('[OK] Database and REST API health check passed');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await disconnectDB();
  }
}

verify().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
