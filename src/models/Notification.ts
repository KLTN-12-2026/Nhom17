import mongoose, { models, Schema, Document } from "mongoose";

export type NotificationType =
  | "room_scheduled"
  | "room_reminder_15m"
  | "room_opened"
  | "room_rescheduled"
  | "room_cancelled"
  | "roadmap_enrolled"
  | "specialization_reviewed"
  | "system";

export interface INotification extends Document {
  user_id: mongoose.Types.ObjectId;
  room_id?: mongoose.Types.ObjectId;
  room_code?: string;
  type: NotificationType;
  title: string;
  message: string;
  action_url?: string;
  is_read: boolean;
  is_cancelled: boolean;
  dedup_key?: string;
  createdAt: Date;
  updatedAt: Date;
}

const NotificationSchema = new Schema<INotification>(
  {
    user_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    room_id: {
      type: Schema.Types.ObjectId,
      ref: "ExamRoom",
      index: true,
    },
    room_code: {
      type: String,
      trim: true,
    },
    type: {
      type: String,
      enum: [
        "room_scheduled",
        "room_reminder_15m",
        "room_opened",
        "room_rescheduled",
        "room_cancelled",
        "roadmap_enrolled",
        "specialization_reviewed",
        "system",
      ],
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    action_url: {
      type: String,
      trim: true,
    },
    is_read: {
      type: Boolean,
      default: false,
      index: true,
    },
    is_cancelled: {
      type: Boolean,
      default: false,
      index: true,
    },
    dedup_key: {
      type: String,
      unique: true,
      sparse: true,
    },
  },
  { timestamps: true }
);

const cachedNotificationModel = models.Notification;
const notificationTypePath = cachedNotificationModel?.schema.path("type") as
  | { enumValues?: string[] }
  | undefined;
if (
  cachedNotificationModel &&
  (!notificationTypePath?.enumValues ||
    !notificationTypePath.enumValues.includes("room_scheduled") ||
    !notificationTypePath.enumValues.includes("roadmap_enrolled") ||
    !notificationTypePath.enumValues.includes("specialization_reviewed"))
) {
  mongoose.deleteModel("Notification");
}

export const Notification =
  models.Notification ||
  mongoose.model<INotification>("Notification", NotificationSchema);
