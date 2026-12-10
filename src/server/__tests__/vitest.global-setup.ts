import path from 'node:path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

let replSet: MongoMemoryReplSet | undefined;

/**
 * Start an isolated in-memory MongoDB replica set when MONGO_URI_TEST is not already supplied.
 * Using a replica set enables real multi-document ACID transactions during integration tests.
 */
export async function setup(): Promise<void> {
  if (process.env.MONGO_URI_TEST) {
    return;
  }

  const downloadDir = path.resolve(process.cwd(), 'node_modules/.cache/mongodb-memory-server');
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    binary: { downloadDir },
  });

  process.env.MONGO_URI_TEST = replSet.getUri();
}

/** Stop the in-memory MongoDB replica set if this global setup started it. */
export async function teardown(): Promise<void> {
  if (replSet) {
    await replSet.stop();
    replSet = undefined;
  }
}
