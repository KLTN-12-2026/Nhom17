import mongoose from "mongoose";
import { Subject } from "@/models/Subject";
import type { SpecializationEvidenceKind } from "@/lib/specialization-evidence";
import {
  TeacherSpecialization,
  type SpecializationStatus,
} from "@/models/TeacherSpecialization";

const DEFAULT_SUBJECTS = [
  {
    subject_name: "Toán Học THPT",
    description: "Đại số, Giải tích và Hình học chương trình THPT",
  },
  {
    subject_name: "Vật Lý THPT",
    description: "Cơ học, Dao động, Sóng, Điện xoay chiều và Vật lý hạt nhân",
  },
  {
    subject_name: "Hóa Học THPT",
    description: "Hóa đại cương, Hóa vô cơ và Hóa hữu cơ THPT",
  },
  {
    subject_name: "Sinh Học THPT",
    description: "Di truyền, Tiến hóa, Sinh thái và Sinh học cơ thể",
  },
  {
    subject_name: "Tiếng Anh THPT",
    description: "Ngữ pháp, Từ vựng, Đọc hiểu và Giao tiếp tiếng Anh THPT",
  },
  {
    subject_name: "Ngữ Văn THPT",
    description: "Đọc hiểu văn bản và Nghị luận văn học, xã hội",
  },
  {
    subject_name: "Lịch Sử THPT",
    description: "Lịch sử Việt Nam và Lịch sử Thế giới hiện đại",
  },
  {
    subject_name: "Địa Lý THPT",
    description: "Địa lý tự nhiên, Địa lý kinh tế - xã hội Việt Nam",
  },
  {
    subject_name: "Tin Học THPT",
    description: "Thuật toán, Lập trình, Cơ sở dữ liệu và Mạng máy tính",
  },
];

export interface SerializedSubjectOption {
  _id: string;
  subject_name: string;
  description: string;
  is_locked: boolean;
}

export interface SerializedTeacherSpecialization {
  _id: string;
  user_id: string;
  subject_id: string;
  subject_name: string;
  status: SpecializationStatus;
  rejection_reason: string;
  submitted_at: string;
  reviewed_at: string | null;
  reviewed_by_name: string | null;
  evidence_kind?: SpecializationEvidenceKind;
}

export interface InstructorSpecializationsPayload {
  availableSubjects: SerializedSubjectOption[];
  recognizedSpecializations: SerializedSubjectOption[];
  registrations: SerializedTeacherSpecialization[];
}

export async function getApprovedSpecializationsByUser(
  userIds: mongoose.Types.ObjectId[],
) {
  const byUser = new Map<string, Pick<SerializedSubjectOption, "_id" | "subject_name">[]>();
  if (userIds.length === 0) return byUser;

  const rows = await TeacherSpecialization.find({
    user_id: { $in: userIds },
    status: "approved",
  })
    .select("user_id subject_id")
    .populate("subject_id", "subject_name")
    .lean<{
      user_id: mongoose.Types.ObjectId;
      subject_id: { _id: mongoose.Types.ObjectId; subject_name: string } | null;
    }[]>();

  for (const { user_id, subject_id } of rows) {
    if (!subject_id) continue;
    const key = String(user_id);
    const subjects = byUser.get(key) ?? [];
    subjects.push({ _id: String(subject_id._id), subject_name: subject_id.subject_name });
    byUser.set(key, subjects);
  }
  return byUser;
}

export async function ensureDefaultSubjectsIfEmpty() {
  const count = await Subject.countDocuments();
  if (count > 0) return;

  for (const item of DEFAULT_SUBJECTS) {
    await Subject.updateOne(
      { subject_name: item.subject_name },
      {
        $setOnInsert: {
          subject_name: item.subject_name,
          description: item.description,
          is_locked: false,
          created_by: null,
        },
      },
      { upsert: true },
    );
  }
}

export async function getInstructorSpecializationsPayload(
  userId: string,
): Promise<InstructorSpecializationsPayload> {
  await ensureDefaultSubjectsIfEmpty();

  const userObjId = new mongoose.Types.ObjectId(userId);
  const [rawSubjects, rawRegistrations] = await Promise.all([
    Subject.find({})
      .select("subject_name description is_locked")
      .sort({ subject_name: 1 })
      .lean(),
    TeacherSpecialization.find({ user_id: userObjId })
      .populate("subject_id", "subject_name description is_locked")
      .populate("reviewed_by", "name email")
      .sort({ submitted_at: -1, updatedAt: -1 })
      .lean(),
  ]);

  const availableSubjects: SerializedSubjectOption[] = rawSubjects.map((s) => ({
    _id: String(s._id),
    subject_name: s.subject_name,
    description: s.description || "",
    is_locked: Boolean(s.is_locked),
  }));

  const subjectMap = new Map(availableSubjects.map((s) => [s._id, s]));

  const registrations: SerializedTeacherSpecialization[] = [];
  const recognizedSpecializations: SerializedSubjectOption[] = [];

  for (const row of rawRegistrations) {
    const subjectObj = row.subject_id as
      | {
          _id?: unknown;
          subject_name?: string;
          description?: string;
          is_locked?: boolean;
        }
      | mongoose.Types.ObjectId
      | null;

    const subjectId =
      subjectObj && typeof subjectObj === "object" && "_id" in subjectObj
        ? String(subjectObj._id)
        : subjectObj
          ? String(subjectObj)
          : "";

    const subjectInfo = subjectMap.get(subjectId);
    const subjectName =
      subjectObj &&
      typeof subjectObj === "object" &&
      "subject_name" in subjectObj &&
      subjectObj.subject_name
        ? subjectObj.subject_name
        : subjectInfo?.subject_name || "Môn học đã bị xóa";

    const reviewerObj = row.reviewed_by as
      | { name?: string; email?: string }
      | null
      | undefined;

    const status = row.status as SpecializationStatus;

    registrations.push({
      _id: String(row._id),
      user_id: String(row.user_id),
      subject_id: subjectId,
      subject_name: subjectName,
      status,
      rejection_reason: row.rejection_reason || "",
      submitted_at: new Date(row.submitted_at || row.createdAt).toISOString(),
      reviewed_at: row.reviewed_at
        ? new Date(row.reviewed_at).toISOString()
        : null,
      reviewed_by_name: reviewerObj?.name || null,
      evidence_kind: row.evidence?.kind,
    });

    if (status === "approved" && subjectInfo) {
      recognizedSpecializations.push(subjectInfo);
    }
  }

  return {
    availableSubjects,
    recognizedSpecializations,
    registrations,
  };
}
