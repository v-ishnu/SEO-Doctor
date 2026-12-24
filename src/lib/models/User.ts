import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { UserPlan } from '@/lib/plans';

export interface UserDocument {
  _id: Types.ObjectId;
  name?: string | null;
  email?: string | null;
  emailVerified?: Date | null;
  image?: string | null;
  plan: UserPlan;
  /** Prepaid pass expiry timestamp (null for free or perpetual test plans). */
  planExpiresAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

/**
 * Mongoose view over Auth.js's `users` collection.
 * The `plan` field defaults to `'free'` and may only be changed via verified
 * BTCPay Server settled webhooks or the CLI scripts (`set-user-plan.ts`,
 * `review-payment.ts`).
 */
const UserSchema = new Schema<UserDocument>(
  {
    name: { type: String, default: null },
    email: { type: String, default: null },
    emailVerified: { type: Date, default: null },
    image: { type: String, default: null },
    plan: {
      type: String,
      enum: ['free', 'pro', 'agency'],
      default: 'free',
      required: true,
    },
    planExpiresAt: { type: Date, default: null },
  },
  {
    collection: 'users',
    strict: false,
    timestamps: true,
  }
);

export const UserModel: Model<UserDocument> =
  (mongoose.models.User as Model<UserDocument> | undefined) ??
  mongoose.model<UserDocument>('User', UserSchema);
