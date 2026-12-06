import app from './app.js';
import { config } from './config.js';
import { connectDatabase, disconnectDatabase } from './db.js';
import mongoose from 'mongoose';

const server = app.listen(config.port, config.host, () => {
  console.info(`Nisar's Frame API release ${config.releaseId} listening on ${config.host}:${config.port}.`);
});

let shutdownPromise;
let retryTimer;
let reconnectDelay = 5000;
let stopping = false;

async function connectWithRetry() {
  if (stopping) return;
  try {
    await connectDatabase();
    reconnectDelay = 5000;
  } catch (error) {
    scheduleReconnect(error);
  }
}

function scheduleReconnect(error) {
  if (error) console.error(`MongoDB connection failed: ${error.message}`);
  if (stopping || retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = undefined;
    connectWithRetry().catch((retryError) => {
      scheduleReconnect(retryError);
    });
  }, reconnectDelay);
  retryTimer.unref();
  reconnectDelay = Math.min(reconnectDelay * 2, 60000);
}

mongoose.connection.on('disconnected', () => {
  console.error('MongoDB connection was lost; scheduling reconnection.');
  scheduleReconnect();
});

connectWithRetry().catch((error) => {
  console.error(`MongoDB startup supervision failed: ${error.message}`);
});

const shutdown = (signal) => {
  if (shutdownPromise) return shutdownPromise;
  stopping = true;
  if (retryTimer) clearTimeout(retryTimer);
  console.info(`Received ${signal}; shutting down the API and MongoDB.`);
  shutdownPromise = (async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await disconnectDatabase();
  })();
  return shutdownPromise;
};

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    shutdown(signal).catch((error) => {
      console.error(`Graceful shutdown failed: ${error.message}`);
      process.exitCode = 1;
    });
  });
}
