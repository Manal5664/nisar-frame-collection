import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { config, projectRoot } from './config.js';

let memoryServer;
let connectionAttempt;

function embeddedMongoUri() {
  if (!Number.isInteger(config.mongoDevPort) || config.mongoDevPort < 1 || config.mongoDevPort > 65535) {
    throw new Error(`MONGO_DEV_PORT must be a valid TCP port; received "${process.env.MONGO_DEV_PORT}".`);
  }
  return `mongodb://127.0.0.1:${config.mongoDevPort}/?replicaSet=${encodeURIComponent(config.mongoReplicaSetName)}`;
}

async function connect(uri, serverSelectionTimeoutMS = 10000) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS });
  if (process.env.NODE_ENV === 'production') {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    if (!hello.setName && hello.msg !== 'isdbgrid') {
      await mongoose.disconnect();
      throw new Error('Production MongoDB must be a replica set or sharded cluster; transactions are required.');
    }
  }
  console.info(`MongoDB connected (${mongoose.connection.name}) at ${mongoose.connection.host}:${mongoose.connection.port}.`);
}

export async function connectDatabase({ startEmbedded = true } = {}) {
  if (mongoose.connection.readyState === 1) return;
  if (connectionAttempt) return connectionAttempt;

  connectionAttempt = (async () => {
    let uri = config.mongoUri;

    if (!uri && config.useEmbeddedMongo) {
      uri = embeddedMongoUri();
      if (!startEmbedded) {
        try {
          await connect(uri, 3000);
        } catch (error) {
          throw new Error(
            `Could not connect to the existing development MongoDB at 127.0.0.1:${config.mongoDevPort}. ` +
            `Start the API with "npm run dev:api" first; admin tools do not start their own MongoDB. ${error.message}`,
            { cause: error },
          );
        }
        return;
      }

      try {
        await connect(uri, 1500);
        console.info('Reusing the existing development MongoDB; this process will not own its lifecycle.');
        return;
      } catch {
        await mongoose.disconnect();
      }

      const dataDirectory = path.join(projectRoot, 'server', '.data');
      await fs.mkdir(dataDirectory, { recursive: true });
      try {
        const { MongoMemoryReplSet } = await import('mongodb-memory-server');
        memoryServer = await MongoMemoryReplSet.create({
          replSet: { count: 1, name: config.mongoReplicaSetName },
          instanceOpts: [{
            dbPath: dataDirectory,
            ip: '127.0.0.1',
            port: config.mongoDevPort,
          }],
        });
      } catch (error) {
        try {
          await connect(uri);
          console.info('Another API process owns the development MongoDB; reusing its active instance.');
          return;
        } catch (connectionError) {
          throw new Error(
            `Could not start or connect to the local MongoDB at 127.0.0.1:${config.mongoDevPort} ` +
            `using existing data at ${dataDirectory}. Check for another process using the port or database files. ` +
            `No data was removed. Startup error: ${error.message}; connection error: ${connectionError.message}`,
            { cause: error },
          );
        }
      }
      console.info(`Started the persistent development MongoDB on 127.0.0.1:${config.mongoDevPort}.`);
    }

    if (!uri) {
      throw new Error('MONGO_URI is required when the embedded development database is disabled.');
    }

    try {
      await connect(uri);
    } catch (error) {
      if (memoryServer) {
        await memoryServer.stop();
        memoryServer = undefined;
      }
      throw new Error(`Could not connect Mongoose to the configured MongoDB server: ${error.message}`, { cause: error });
    }
  })();

  try {
    await connectionAttempt;
  } finally {
    connectionAttempt = undefined;
  }
}

export async function disconnectDatabase() {
  let shutdownError;
  try {
    await mongoose.disconnect();
  } catch (error) {
    shutdownError = error;
  }

  if (memoryServer) {
    const server = memoryServer;
    memoryServer = undefined;
    try {
      await server.stop();
    } catch (error) {
      shutdownError ||= error;
    }
  }

  if (shutdownError) {
    throw new Error(`MongoDB did not shut down cleanly: ${shutdownError.message}`, { cause: shutdownError });
  }
}
