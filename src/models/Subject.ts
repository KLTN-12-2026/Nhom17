import mongoose, { models, Schema, Document } from "mongoose";

export interface ISubject extends Document {
  subject_name: string;
  description?: string;
  is_locked?: boolean;
  created_by?: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const SubjectSchema = new Schema<ISubject>(
  {
    subject_name: {
      type: String,
      required: [true, "Tên môn học là bắt buộc"],
      trim: true,
      unique: true,
      maxlength: 100,
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    is_locked: {
      type: Boolean,
      default: false,
    },
    created_by: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

export const Subject =
  models.Subject || mongoose.model<ISubject>("Subject", SubjectSchema);