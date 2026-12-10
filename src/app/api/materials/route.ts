import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { getReadableStudyMaterials } from "@/lib/study-material-access";
import { StudyMaterial } from "@/models/StudyMaterial";

export async function GET(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization([
    "student",
    "instructor",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const subjectId = searchParams.get("subjectId")?.trim() || "";
    const topicId = searchParams.get("topicId")?.trim() || "";

    const filter: Record<string, unknown> = {};
    if (subjectId) {
      if (!mongoose.Types.ObjectId.isValid(subjectId)) {
        return NextResponse.json(
          { success: false, message: "ID môn học không hợp lệ." },
          { status: 400 },
        );
      }
      filter.subject_id = subjectId;
    }

    if (topicId) {
      if (!mongoose.Types.ObjectId.isValid(topicId)) {
        return NextResponse.json(
          { success: false, message: "ID chuyên đề không hợp lệ." },
          { status: 400 },
        );
      }
      filter.topic_id = topicId;
    }

    await connectDB();
    const rawMaterials = await StudyMaterial.find(filter)
      .populate<{ uploaded_by: { _id: mongoose.Types.ObjectId; name: string } | null }>(
        "uploaded_by",
        "name",
      )
      .sort({ createdAt: -1 })
      .lean();

    const readableMaterials = await getReadableStudyMaterials(user, rawMaterials);
    const materials = readableMaterials.map(({ material: m, subject, topic }) => ({
      _id: String(m._id),
      title: m.title,
      subject_id: String(m.subject_id),
      subject_name: subject?.subject_name || "",
      topic_id: m.topic_id ? String(m.topic_id) : null,
      topic_name: topic?.topic_name || "",
      file_name: m.file_name,
      file_size: m.file_size,
      mime_type: m.mime_type,
      uploaded_by: m.uploaded_by?._id
        ? { _id: String(m.uploaded_by._id), name: m.uploaded_by.name || "" }
        : null,
      createdAt: m.createdAt ? new Date(m.createdAt).toISOString() : "",
    }));

    return NextResponse.json(
      { success: true, materials },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("GET /api/materials error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải danh sách tài liệu." },
      { status: 500 },
    );
  }
}
