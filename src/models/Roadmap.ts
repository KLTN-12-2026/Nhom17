//src\models\Roadmap.ts
import mongoose, { models, Schema, Document } from "mongoose";

export interface IRoadmapContent {
  _id?: mongoose.Types.ObjectId;
  content_type: "exam" | "practice" | "lesson"; // loai_noi_dung
  exam_id?: mongoose.Types.ObjectId | null; // dethi_id
  topic_id?: mongoose.Types.ObjectId | null;
  study_material_id?: mongoose.Types.ObjectId | null;
  required?: boolean;
  resource_url?: string;
  file_name?: string;
  title: string;
  order: number; // thu_tu
}

export interface IRoadmapStage {
  _id?: mongoose.Types.ObjectId;
  stage_title: string; // ten_giai_doan
  order: number; // thu_tu
  description?: string; // mo_ta
  pass_score?: number;
  contents: IRoadmapContent[];
}

export type ILegacyRoadmapStage = IRoadmapStage;

export interface IRoadmap extends Document {
  teacher_id: mongoose.Types.ObjectId; // giaovien_id
  subject_id: mongoose.Types.ObjectId;
  title: string; // ten_lo_trinh
  description?: string; // mo_ta
  price: number; // gia_ban
  cover_image?: string; // anh_bia
  is_published: boolean; // da_xuat_ban
  chapter_unlocking?: boolean;
  chapter_config_locked?: boolean;
  contents: IRoadmapContent[];
  stages?: IRoadmapStage[];
  createdAt: Date;
  updatedAt: Date;
}

const RoadmapContentSchema = new Schema<IRoadmapContent>({
  content_type: {
    type: String,
    enum: ["exam", "practice", "lesson"],
    default: "exam",
    required: true,
  },
  exam_id: {
    type: Schema.Types.ObjectId,
    ref: "Exam",
    default: null,
  },
  topic_id: {
    type: Schema.Types.ObjectId,
    ref: "Topic",
    default: null,
  },
  study_material_id: { type: Schema.Types.ObjectId, ref: "StudyMaterial", default: null },
  required: { type: Boolean, default: true },
  resource_url: {
    type: String,
    trim: true,
    default: "",
    maxlength: 2048,
  },
  file_name: {
    type: String,
    trim: true,
    default: "",
    maxlength: 255,
  },
  title: {
    type: String,
    required: true,
    trim: true,
  },
  order: {
    type: Number,
    required: true,
    min: 1,
  },
});

const RoadmapStageSchema = new Schema<IRoadmapStage>({
  stage_title: {
    type: String,
    required: [true, "Tên giai đoạn là bắt buộc"],
    trim: true,
    maxlength: 150,
  },
  order: {
    type: Number,
    required: true,
    min: 1,
  },
  description: {
    type: String,
    trim: true,
    default: "",
  },
  pass_score: { type: Number, min: 0.1, max: 10, default: 7 },
  contents: {
    type: [RoadmapContentSchema],
    default: [],
  },
});

/**
 * Model: Roadmap (LoTrinhHoc)
 * Phân hệ 5: Lộ trình học & Doanh thu
 * Nội dung học được lưu trực tiếp trong lộ trình.
 */
const RoadmapSchema = new Schema<IRoadmap>(
  {
    subject_id: {
      type: Schema.Types.ObjectId,
      ref: "Subject",
      required: [true, "Môn học của lộ trình là bắt buộc"],
      index: true,
    },
    teacher_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Giáo viên tạo lộ trình là bắt buộc"],
      index: true,
    },
    title: {
      type: String,
      required: [true, "Tên lộ trình là bắt buộc"],
      trim: true,
      maxlength: 200,
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    price: {
      type: Number,
      default: 0,
      min: [0, "Giá bán không được nhỏ hơn 0"],
    },
    cover_image: {
      type: String,
      trim: true,
      default: "",
    },
    is_published: {
      type: Boolean,
      default: false,
      index: true,
    },
    chapter_unlocking: { type: Boolean, default: false },
    chapter_config_locked: { type: Boolean, default: false },
    contents: {
      type: [RoadmapContentSchema],
      default: [],
    },
    stages: {
      type: [RoadmapStageSchema],
      default: [],
    },
  },
  {
    timestamps: true,
  },
);

const cachedRoadmapModel = models.Roadmap;
if (cachedRoadmapModel && [
  "chapter_unlocking",
  "chapter_config_locked",
  "stages.pass_score",
  "stages.contents.required",
  "stages.contents.study_material_id",
  "contents.required",
  "contents.study_material_id",
].some((field) => !cachedRoadmapModel.schema.path(field))) {
  mongoose.deleteModel("Roadmap");
}

export const Roadmap =
  models.Roadmap || mongoose.model<IRoadmap>("Roadmap", RoadmapSchema);
