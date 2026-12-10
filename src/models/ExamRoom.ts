//src\models\ExamRoom.ts
import mongoose, { models, Schema, Document } from "mongoose";

export interface IRoomCandidate {
  _id?: mongoose.Types.ObjectId;
  user_id: mongoose.Types.ObjectId; // hocvien_id
  joined_at: Date; // vao_phong_luc
  last_seen_at?: Date; // lan_tuong_tac_cuoi
  connection_status: "connected" | "disconnected" | "submitted"; // trang_thai_ket_noi
  camera_status?:
    | "not_checked"
    | "camera"
    | "demo"
    | "no_device"
    | "permission_denied"
    | "busy"
    | "unsupported"
    | "skipped";
}

export interface IExamRoom extends Document {
  room_code: string; // ma_phong
  exam_id: mongoose.Types.ObjectId; // dethi_id
  teacher_id: mongoose.Types.ObjectId; // giaovien_id
  start_time: Date; // bat_dau_luc
  end_time: Date; // ket_thuc_luc
  status: "waiting" | "in_progress" | "finished" | "cancelled"; // trang_thai: Cho | DangThi | KetThuc | DaHuy
  roadmap_id?: mongoose.Types.ObjectId | null; // Lộ trình luyện thi gắn với phòng thi
  invited_students?: mongoose.Types.ObjectId[]; // Danh sách học viên được mời dự thi
  require_camera?: boolean; // Yêu cầu bật camera khi thi
  candidates: IRoomCandidate[]; // ThiSinhPhongThi nhúng
  camera_required: boolean;
  demo_mode: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Subdocument: RoomCandidateSchema (ThiSinhPhongThi)
 * Tương ứng bảng ThiSinhPhongThi trong sơ đồ CSDL
 */
const RoomCandidateSchema = new Schema<IRoomCandidate>({
  user_id: {
    type: Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  joined_at: {
    type: Date,
    default: Date.now,
  },
  last_seen_at: {
    type: Date,
    default: Date.now,
  },
  connection_status: {
    type: String,
    enum: ["connected", "disconnected", "submitted"],
    default: "connected",
  },
  camera_status: {
    type: String,
    enum: [
      "not_checked",
      "camera",
      "demo",
      "no_device",
      "permission_denied",
      "busy",
      "unsupported",
      "skipped",
    ],
    default: "not_checked",
  },
});

/**
 * Model: ExamRoom (PhongThi)
 * Phân hệ 3: Đề thi & Phòng thi trực tiếp (Socket.IO)
 * Tương ứng bảng PhongThi & nhúng ThiSinhPhongThi
 */
const ExamRoomSchema = new Schema<IExamRoom>(
  {
    room_code: {
      type: String,
      required: [true, "Mã phòng thi là bắt buộc"],
      unique: true,
      uppercase: true,
      trim: true,
      maxlength: 20,
    },
    exam_id: {
      type: Schema.Types.ObjectId,
      ref: "Exam",
      required: [true, "Đề thi là bắt buộc"],
      index: true,
    },
    teacher_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Giáo viên chủ trì là bắt buộc"],
      index: true,
    },
    start_time: {
      type: Date,
      required: [true, "Thời gian bắt đầu là bắt buộc"],
    },
    end_time: {
      type: Date,
      required: [true, "Thời gian kết thúc là bắt buộc"],
    },
    status: {
      type: String,
      enum: ["waiting", "in_progress", "finished", "cancelled"],
      default: "waiting",
      index: true,
    },
    roadmap_id: {
      type: Schema.Types.ObjectId,
      ref: "Roadmap",
      default: null,
      index: true,
    },
    invited_students: {
      type: [Schema.Types.ObjectId],
      ref: "User",
      default: [],
    },
    require_camera: {
      type: Boolean,
      default: true,
    },
    candidates: {
      type: [RoomCandidateSchema],
      default: [],
    },
    camera_required: {
      type: Boolean,
      default: true,
    },
    demo_mode: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  },
);

const cachedExamRoomModel = models.ExamRoom;
if (cachedExamRoomModel && !cachedExamRoomModel.schema.path("roadmap_id")) {
  mongoose.deleteModel("ExamRoom");
}

export const ExamRoom =
  models.ExamRoom || mongoose.model<IExamRoom>("ExamRoom", ExamRoomSchema);
