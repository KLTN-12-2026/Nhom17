import mongoose, { models, Schema, Document } from "mongoose";

export type SpecializationStatus = "pending" | "approved" | "rejected";

export interface ITeacherSpecialization extends Document {
  user_id: mongoose.Types.ObjectId;
  subject_id: mongoose.Types.ObjectId;
  status: SpecializationStatus;
  rejection_reason?: string;
  submitted_at: Date;
  reviewed_by?: mongoose.Types.ObjectId | null;
  reviewed_at?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const TeacherSpecializationSchema = new Schema<ITeacherSpecialization>(
  {
    user_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Giáo viên là bắt buộc"],
      index: true,
    },
    subject_id: {
      type: Schema.Types.ObjectId,
      ref: "Subject",
      required: [true, "Môn học là bắt buộc"],
      index: true,
    },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
      index: true,
    },
    rejection_reason: {
      type: String,
      trim: true,
      default: "",
      maxlength: 500,
    },
    submitted_at: {
      type: Date,
      default: Date.now,
    },
    reviewed_by: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewed_at: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

TeacherSpecializationSchema.index(
  { user_id: 1, subject_id: 1 },
  { unique: true },
);
TeacherSpecializationSchema.index({ user_id: 1, status: 1 });

export const TeacherSpecialization =
  models.TeacherSpecialization ||
  mongoose.model<ITeacherSpecialization>(
    "TeacherSpecialization",
    TeacherSpecializationSchema,
  );

