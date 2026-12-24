import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface AdminAuditLogDocument {
  _id: Types.ObjectId;
  actorUserId: Types.ObjectId;
  actorEmail: string | null;
  action:
    | 'payment_approved'
    | 'payment_rejected'
    | 'subscription_assigned'
    | 'subscription_changed'
    | 'subscription_extended'
    | 'subscription_shortened'
    | 'subscription_renewed'
    | 'subscription_revoked'
    | 'quota_adjusted'
    | 'wallet_settings_updated'
    | 'payment_settings_updated';
  targetType: 'payment' | 'user' | 'settings';
  targetId: string;
  details: Record<string, unknown>;
  createdAt: Date;
}

const AdminAuditLogSchema = new Schema<AdminAuditLogDocument>(
  {
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    actorEmail: { type: String, default: null },
    action: { type: String, required: true },
    targetType: { type: String, enum: ['payment', 'user', 'settings'], required: true },
    targetId: { type: String, required: true },
    details: { type: Schema.Types.Mixed, default: {} },
  },
  {
    collection: 'admin_audit_logs',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

AdminAuditLogSchema.index({ createdAt: -1 });
AdminAuditLogSchema.index({ targetType: 1, targetId: 1 });

export const AdminAuditLogModel: Model<AdminAuditLogDocument> =
  (mongoose.models.AdminAuditLog as Model<AdminAuditLogDocument> | undefined) ??
  mongoose.model<AdminAuditLogDocument>('AdminAuditLog', AdminAuditLogSchema);
