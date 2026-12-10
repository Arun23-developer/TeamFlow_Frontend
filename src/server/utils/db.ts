import mongoose, { type ClientSession } from 'mongoose';

async function supportsTransactions(): Promise<boolean> {
  const admin = mongoose.connection.db?.admin();
  if (!admin) return false;

  try {
    const info = await admin.command({ hello: 1 });
    return Boolean(info?.setName);
  } catch {
    return false;
  }
}

/**
 * Execute multi-document writes inside a MongoDB transaction when running on a replica set,
 * or sequentially without a session on standalone MongoDB instances.
 */
export async function runInTransaction<T>(
  work: (session: ClientSession | null) => Promise<T>
): Promise<T> {
  if (!(await supportsTransactions())) {
    return work(null);
  }

  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
