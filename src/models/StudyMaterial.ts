import mongoose, { Document, Schema, models, type Model } from "mongoose";

export interface IStudyMaterial extends Document {
  title: string;
  subject_id: mongoose.Types.ObjectId;
  topic_id?: mongoose.Types.ObjectId | null;
  file_name: string;
  stored_name: string;
  file_size: number;
  mime_type: string;
  uploaded_by: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const StudyMaterialSchema = new Schema<IStudyMaterial>(
  {
    title: {
      type: String,
      required: [true, "Tên tài liệu là bắt buộc"],
      trim: true,
      maxlength: 200,
    },
    subject_id: {
      type: Schema.Types.ObjectId,
      ref: "Subject",
      required: [true, "Môn học là bắt buộc"],
      index: true,
    },
    topic_id: {
      type: Schema.Types.ObjectId,
      ref: "Topic",
      default: null,
      index: true,
    },
    file_name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    stored_name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    file_size: {
      type: Number,
      required: true,
      min: 1,
    },
    mime_type: {
      type: String,
      required: true,
      trim: true,
    },
    uploaded_by: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
  },
  {
    timestamps: true,
  },
);

export const StudyMaterial: Model<IStudyMaterial> =
  models.StudyMaterial ||
  mongoose.model<IStudyMaterial>("StudyMaterial", StudyMaterialSchema);
