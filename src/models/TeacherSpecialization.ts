import mongoose, { models, Schema, Document } from "mongoose";
import type { SpecializationEvidenceFile } from "@/lib/cloudinary-specialization-evidence";
import { specializationEvidenceKinds } from "@/lib/specialization-evidence";

export type SpecializationStatus = "pending" | "approved" | "rejected";

export interface ITeacherSpecialization extends Document {
  user_id: mongoose.Types.ObjectId;
  subject_id: mongoose.Types.ObjectId;
  status: SpecializationStatus;
  rejection_reason?: string;
  submitted_at: Date;
  reviewed_by?: mongoose.Types.ObjectId | null;
  reviewed_at?: Date | null;
  evidence?: SpecializationEvidenceFile;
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
    evidence: {
      type: new Schema<SpecializationEvidenceFile>(
        {
          kind: { type: String, enum: specializationEvidenceKinds, required: true },
          public_id: { type: String, required: true },
          resource_type: { type: String, enum: ["image"], required: true },
          format: { type: String, enum: ["pdf", "jpg", "png", "webp"], required: true },
        },
        { _id: false },
      ),
      default: undefined,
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

// A model cached before a development reload would silently drop evidence from updates.
const cachedSpecializationModel = models.TeacherSpecialization;
if (
  process.env.NODE_ENV === "development" &&
  cachedSpecializationModel &&
  !cachedSpecializationModel.schema.path("evidence")
) {
  mongoose.deleteModel("TeacherSpecialization");
}

export const TeacherSpecialization =
  models.TeacherSpecialization ||
  mongoose.model<ITeacherSpecialization>(
    "TeacherSpecialization",
    TeacherSpecializationSchema,
  );
