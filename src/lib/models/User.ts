import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { UserPlan } from '@/lib/plans';

export type UserRole = 'user' | 'admin';
export type SubscriptionStatus =
  | 'none'
  | 'pending'
  | 'active'
  | 'expired'
  | 'cancelled'
  | 'revoked';

export interface UserDocument {
  _id: Types.ObjectId;
  name?: string | null;
  email?: string | null;
  emailVerified?: Date | null;
  image?: string | null;
  role?: UserRole;
  plan: UserPlan;
  subscriptionStatus?: SubscriptionStatus;
  /** Prepaid pass expiry timestamp (null for free or perpetual test plans). */
  planExpiresAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

/**
 * Mongoose view over Auth.js's `users` collection.
 * The `plan` field defaults to `'free'` and may only be changed by authorized
 * administrators, verified manual subscription assignments, or CLI scripts.
 */
const UserSchema = new Schema<UserDocument>(
  {
    name: { type: String, default: null },
    email: { type: String, default: null },
    emailVerified: { type: Date, default: null },
    image: { type: String, default: null },
    role: {
      type: String,
      enum: ['user', 'admin'],
      default: 'user',
    },
    plan: {
      type: String,
      enum: ['free', 'pro', 'agency'],
      default: 'free',
      required: true,
    },
    subscriptionStatus: {
      type: String,
      enum: ['none', 'pending', 'active', 'expired', 'cancelled', 'revoked'],
      default: 'none',
    },
    planExpiresAt: { type: Date, default: null },
  },
  {
    collection: 'users',
    strict: false,
    timestamps: true,
  }
);

UserSchema.index({ planExpiresAt: 1 });
UserSchema.index({ email: 1 });

export const UserModel: Model<UserDocument> =
  (mongoose.models.User as Model<UserDocument> | undefined) ??
  mongoose.model<UserDocument>('User', UserSchema);
