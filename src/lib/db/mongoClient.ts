import { MongoClient } from 'mongodb';
import { getEnv } from '@/lib/env';

declare global {
  var __seoDoctorMongoClientPromise: Promise<MongoClient> | undefined;
}

/**
 * Shared cached MongoClient promise used exclusively by Auth.js's MongoDBAdapter
 * so sessions, users, and accounts live alongside our Mongoose collections.
 */
export function getMongoClientPromise(): Promise<MongoClient> {
  if (!globalThis.__seoDoctorMongoClientPromise) {
    const uri = getEnv().MONGODB_URI;
    const client = new MongoClient(uri);
    globalThis.__seoDoctorMongoClientPromise = client.connect();
  }
  return globalThis.__seoDoctorMongoClientPromise;
}
