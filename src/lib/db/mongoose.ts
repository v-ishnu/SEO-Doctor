import mongoose from 'mongoose';
import { getEnv } from '@/lib/env';

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

declare global {
  var __seoDoctorMongoose: MongooseCache | undefined;
}

const cache: MongooseCache = globalThis.__seoDoctorMongoose ?? {
  conn: null,
  promise: null,
};

globalThis.__seoDoctorMongoose = cache;

export async function connectToDatabase(uri?: string): Promise<typeof mongoose> {
  if (cache.conn && cache.conn.connection.readyState === 1) {
    return cache.conn;
  }

  if (!cache.promise) {
    const mongoUri = uri ?? getEnv().MONGODB_URI;
    cache.promise = mongoose
      .connect(mongoUri, {
        bufferCommands: false,
        serverSelectionTimeoutMS: 5000,
      })
      .then((instance) => instance);
  }

  try {
    cache.conn = await cache.promise;
    return cache.conn;
  } catch (error) {
    cache.promise = null;
    throw error;
  }
}
