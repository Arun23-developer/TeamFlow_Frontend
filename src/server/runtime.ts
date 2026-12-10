import http from 'node:http';
import path from 'node:path';
import mongoose from 'mongoose';
import { app } from './app';
import { seedDemoData } from './seed';

interface TeamFlowRuntimeState {
  initPromise?: Promise<{ baseUrl: string }>;
  server?: http.Server;
  replSet?: { stop: () => Promise<boolean> };
}

const globalForRuntime = globalThis as typeof globalThis & {
  __teamflowRuntime?: TeamFlowRuntimeState;
};

async function startRuntime(): Promise<{ baseUrl: string }> {
  const state = (globalForRuntime.__teamflowRuntime ??= {});

  if (mongoose.connection.readyState === 0) {
    let mongoUri = process.env.MONGO_URI;

    if (!mongoUri) {
      const { MongoMemoryReplSet } = await import('mongodb-memory-server');
      const downloadDir = path.resolve(process.cwd(), 'node_modules/.cache/mongodb-memory-server');
      const replSet = await MongoMemoryReplSet.create({
        replSet: { count: 1 },
        binary: { downloadDir },
      });
      state.replSet = replSet;
      mongoUri = replSet.getUri();
    }

    await mongoose.connect(mongoUri);
    await seedDemoData();
  }

  if (!state.server || !state.server.listening) {
    const server = http.createServer(app);
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
    state.server = server;
  }

  const address = state.server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to resolve TeamFlow internal server address');
  }

  return { baseUrl: `http://127.0.0.1:${address.port}` };
}

/**
 * Lazily initialize the database connection, demo seed data, and internal Express listener
 * shared across Next.js Route Handler invocations.
 */
export async function getTeamFlowRuntime(): Promise<{ baseUrl: string }> {
  const state = (globalForRuntime.__teamflowRuntime ??= {});
  if (!state.initPromise) {
    state.initPromise = startRuntime().catch((err) => {
      state.initPromise = undefined;
      throw err;
    });
  }
  return state.initPromise;
}
