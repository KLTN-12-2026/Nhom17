import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { ExamAttempt } from "@/models";

const violationSchema = z.object({
  attempt_id: z.string().min(1),
  room_id: z.string().optional(),
  violation_type: z.enum([
    "tab_switch",
    "multiple_faces",
    "no_face",
    "looking_away",
    "window_blur",
    "fullscreen_exit",
    "devtools_open",
    "copy_paste_attempt",
    "prohibited_item",
    "other",
  ]),
  description: z.string().trim().min(1).max(500),
  evidence_detail: z.string().max(1_000_000).optional().default(""),
});

export async function POST(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization(["student"]);
  if (errorResponse) return errorResponse;

  try {
    const parsedBody = violationSchema.safeParse(await request.json());
    if (!parsedBody.success) {
      return NextResponse.json(
        { success: false, message: "Dữ liệu cảnh báo giám sát không hợp lệ." },
        { status: 400 }
      );
    }

    const body = parsedBody.data;
    if (
      !mongoose.Types.ObjectId.isValid(body.attempt_id) ||
      (body.room_id && !mongoose.Types.ObjectId.isValid(body.room_id))
    ) {
      return NextResponse.json(
        { success: false, message: "ID phiên thi không hợp lệ." },
        { status: 400 }
      );
    }

    await connectDB();
    const attempt = await ExamAttempt.findOne({
      _id: body.attempt_id,
      user_id: new mongoose.Types.ObjectId(user.id),
      attempt_type: "official",
      status: "in_progress",
    });

    if (!attempt) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy phiên thi đang hoạt động." },
        { status: 404 }
      );
    }

    if (
      body.room_id &&
      String(attempt.room_id) !== String(body.room_id)
    ) {
      return NextResponse.json(
        { success: false, message: "Phiên thi không thuộc phòng đã gửi." },
        { status: 403 }
      );
    }

    const lastViolation = attempt.violations[attempt.violations.length - 1];
    if (
      lastViolation?.violation_type === body.violation_type &&
      Date.now() - new Date(lastViolation.violation_time).getTime() < 3000
    ) {
      return NextResponse.json({
        success: true,
        violation_count: Math.min(attempt.violations.length, 3),
        is_revoked: attempt.status === "revoked",
        message: "Cảnh báo này vừa được ghi nhận.",
      });
    }

    const violationCount = attempt.violations.length + 1;
    const now = new Date();
    attempt.violations.push({
      violation_type: body.violation_type,
      violation_time: now,
      violation_count: Math.min(violationCount, 3),
      evidence_detail: body.evidence_detail,
      description: body.description,
      review_status: "pending",
    });

    const isRevoked = violationCount >= 3;
    if (isRevoked) {
      attempt.status = "revoked";
    }
    await attempt.save();

    return NextResponse.json({
      success: true,
      violation_count: Math.min(violationCount, 3),
      is_revoked: isRevoked,
      message: isRevoked
        ? "Bài thi đã bị đình chỉ do vi phạm quy chế quá số lần quy định."
        : "Đã ghi nhận cảnh báo giám sát để giáo viên xem xét.",
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { success: false, message: "Dữ liệu cảnh báo giám sát không hợp lệ." },
        { status: 400 }
      );
    }
    console.error("Lỗi API ghi nhận vi phạm:", error);
    return NextResponse.json(
      { success: false, message: "Lỗi máy chủ khi ghi nhận vi phạm." },
      { status: 500 }
    );
  }
}
