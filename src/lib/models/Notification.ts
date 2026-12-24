import mongoose, { Schema, type Model, type Types } from 'mongoose';

export type NotificationType =
  | 'payment_submitted'
  | 'payment_approved'
  | 'payment_rejected'
  | 'subscription_updated';

export interface NotificationDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  type: NotificationType;
  title: string;
  message: string;
  paymentReference: string | null;
  read: boolean;
  createdAt: Date;
}

const NotificationSchema = new Schema<NotificationDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: {
      type: String,
      enum: [
        'payment_submitted',
        'payment_approved',
        'payment_rejected',
        'subscription_updated',
      ],
      required: true,
    },
    title: { type: String, required: true },
    message: { type: String, required: true },
    paymentReference: { type: String, default: null },
    read: { type: Boolean, default: false, required: true },
  },
  {
    collection: 'notifications',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

NotificationSchema.index({ userId: 1, createdAt: -1 });

export const NotificationModel: Model<NotificationDocument> =
  (mongoose.models.Notification as Model<NotificationDocument> | undefined) ??
  mongoose.model<NotificationDocument>('Notification', NotificationSchema);
