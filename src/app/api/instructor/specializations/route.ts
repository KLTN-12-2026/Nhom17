import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import {
  detectSpecializationEvidenceFormat,
  discardUnlinkedSpecializationEvidence,
  isSpecializationEvidenceStorageConfigured,
  uploadSpecializationEvidence,
  type SpecializationEvidenceFile,
} from "@/lib/cloudinary-specialization-evidence";
import { specializationEvidenceKinds, specializationEvidenceMaxBytes } from "@/lib/specialization-evidence";
import { getInstructorSpecializationsPayload } from "@/lib/specializations";
import { Subject } from "@/models/Subject";
import { TeacherSpecialization } from "@/models/TeacherSpecialization";

const registerSpecializationSchema = z.object({
  subject_ids: z
    .array(z.string().trim().min(1))
    .min(1, "Vui lòng chọn ít nhất một môn học để đăng ký chuyên môn."),
});

/**
 * GET /api/instructor/specializations
 * Giáo viên xem danh sách môn học có sẵn, các môn chuyên môn đã được công nhận và lịch sử đăng ký
 */
export async function GET() {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse || !user) {
    return errorResponse;
  }

  await connectDB();
  const payload = await getInstructorSpecializationsPayload(user.id);

  return NextResponse.json({
    success: true,
    ...payload,
  });
}

/**
 * POST /api/instructor/specializations
 * Giáo viên chọn một hoặc nhiều môn học từ danh sách có sẵn để gửi yêu cầu duyệt chuyên môn
 */
export async function POST(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization(["instructor"]);
  if (errorResponse || !user) {
    return errorResponse;
  }

  if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) {
    return NextResponse.json(
      { success: false, error: "Vui lòng đính kèm tệp minh chứng để gửi đăng ký chuyên môn." },
      { status: 400 },
    );
  }

  if (Number(request.headers.get("content-length")) > specializationEvidenceMaxBytes + 64 * 1024) {
    return NextResponse.json(
      { success: false, error: "Minh chứng phải có dung lượng tối đa 3 MB." },
      { status: 413 },
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json(
      { success: false, error: "Dữ liệu đăng ký gửi lên không hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = registerSpecializationSchema.safeParse({ subject_ids: form.getAll("subject_ids") });
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error:
          parsed.error.issues[0]?.message ??
          "Danh sách môn chuyên môn không hợp lệ.",
      },
      { status: 400 },
    );
  }

  const uniqueSubjectIds = Array.from(new Set(parsed.data.subject_ids));
  const invalidId = uniqueSubjectIds.find(
    (id) => !mongoose.Types.ObjectId.isValid(id),
  );
  if (invalidId) {
    return NextResponse.json(
      { success: false, error: "Mã môn học không hợp lệ." },
      { status: 400 },
    );
  }

  const evidenceFile = form.get("evidence");
  if (!(evidenceFile instanceof File)) {
    return NextResponse.json(
      { success: false, error: "Vui lòng đính kèm tệp minh chứng để gửi đăng ký chuyên môn." },
      { status: 400 },
    );
  }
  if (evidenceFile.size === 0 || evidenceFile.size > specializationEvidenceMaxBytes) {
    return NextResponse.json(
      { success: false, error: "Minh chứng phải có dung lượng từ 1 byte đến 3 MB." },
      { status: 413 },
    );
  }
  const kind = z.enum(specializationEvidenceKinds).safeParse(form.get("evidence_kind"));
  const bytes = Buffer.from(await evidenceFile.arrayBuffer());
  const format = detectSpecializationEvidenceFormat(bytes);
  if (!kind.success || !format) {
    return NextResponse.json(
      { success: false, error: "Chọn loại giấy tờ và tệp PDF, JPG, PNG hoặc WebP hợp lệ." },
      { status: 400 },
    );
  }

  await connectDB();

  const subjectObjectIds = uniqueSubjectIds.map(
    (id) => new mongoose.Types.ObjectId(id),
  );
  const existingSubjects = await Subject.find({
    _id: { $in: subjectObjectIds },
  })
    .select("_id is_locked subject_name")
    .lean();

  if (existingSubjects.length !== subjectObjectIds.length) {
    return NextResponse.json(
      {
        success: false,
        error: "Một hoặc nhiều môn học không tồn tại trong hệ thống.",
      },
      { status: 404 },
    );
  }

  const lockedSubject = existingSubjects.find((s) => Boolean(s.is_locked));
  if (lockedSubject) {
    return NextResponse.json(
      {
        success: false,
        code: "SUBJECT_LOCKED",
        error: "Không thể đăng ký chuyên môn cho môn học đang bị khóa.",
      },
      { status: 403 },
    );
  }

  const userObjId = new mongoose.Types.ObjectId(user.id);
  const unavailable = await TeacherSpecialization.countDocuments({
    user_id: userObjId,
    subject_id: { $in: subjectObjectIds },
    status: { $ne: "rejected" },
  });
  if (unavailable === subjectObjectIds.length) {
    return NextResponse.json(
      { success: false, error: "Các môn bạn chọn đã được công nhận hoặc đang chờ duyệt." },
      { status: 400 },
    );
  }
  if (!isSpecializationEvidenceStorageConfigured()) {
    return NextResponse.json(
      { success: false, error: "Máy chủ chưa cấu hình kho minh chứng Cloudinary." },
      { status: 503 },
    );
  }
  let evidence: SpecializationEvidenceFile;
  try {
    evidence = await uploadSpecializationEvidence(bytes, kind.data, format);
  } catch {
    return NextResponse.json(
      { success: false, error: "Không thể tải minh chứng lên Cloudinary. Vui lòng thử lại." },
      { status: 502 },
    );
  }

  const now = new Date();
  let createdOrResubmittedCount = 0;

  for (const subjectObjId of subjectObjectIds) {
    const registration = { user_id: userObjId, subject_id: subjectObjId };
    const pending = {
      status: "pending",
      rejection_reason: "",
      submitted_at: now,
      reviewed_by: null,
      reviewed_at: null,
      evidence,
    };
    const resubmitted = await TeacherSpecialization.updateOne(
      { ...registration, status: "rejected" },
      { $set: pending },
    );
    if (resubmitted.modifiedCount) {
      createdOrResubmittedCount += 1;
      continue;
    }
    const created = await TeacherSpecialization.updateOne(
      registration,
      { $setOnInsert: { ...pending, createdAt: now, updatedAt: now } },
      { upsert: true, timestamps: false },
    );
    createdOrResubmittedCount += created.upsertedCount;
  }

  if (createdOrResubmittedCount === 0) {
    await discardUnlinkedSpecializationEvidence(evidence);
    return NextResponse.json(
      {
        success: false,
        error:
          "Các môn bạn chọn hiện đã được công nhận hoặc đang chờ Admin duyệt.",
      },
      { status: 400 },
    );
  }

  const payload = await getInstructorSpecializationsPayload(user.id);

  return NextResponse.json(
    {
      success: true,
      message: `Đã gửi đăng ký ${createdOrResubmittedCount} môn chuyên môn. Vui lòng chờ Admin phê duyệt.`,
      ...payload,
    },
    { status: 201 },
  );
}
