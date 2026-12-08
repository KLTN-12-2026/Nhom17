import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import {
  isSpecializationEvidenceStorageConfigured,
  signSpecializationEvidenceDownload,
} from "@/lib/cloudinary-specialization-evidence";
import { TeacherSpecialization } from "@/models/TeacherSpecialization";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await checkApiAuthorization(["instructor", "admin"]);
  if (errorResponse || !user) return errorResponse;

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ success: false, error: "Mã yêu cầu không hợp lệ." }, { status: 400 });
  }

  await connectDB();
  const registration = await TeacherSpecialization.findOne({
    _id: id,
    ...(user.role === "instructor" && { user_id: user.id }),
  }).select("evidence").lean();
  if (!registration?.evidence) {
    return NextResponse.json({ success: false, error: "Không tìm thấy minh chứng." }, { status: 404 });
  }
  if (!isSpecializationEvidenceStorageConfigured()) {
    return NextResponse.json(
      { success: false, error: "Máy chủ chưa cấu hình kho minh chứng Cloudinary." },
      { status: 503 },
    );
  }

  return NextResponse.redirect(signSpecializationEvidenceDownload(registration.evidence), {
    status: 303,
    headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}
