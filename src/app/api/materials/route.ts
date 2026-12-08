import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { StudyMaterial } from "@/models/StudyMaterial";

export async function GET(request: Request) {
  const { errorResponse } = await checkApiAuthorization([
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
      .populate("subject_id", "subject_name")
      .populate("topic_id", "topic_name")
      .populate("uploaded_by", "name email")
      .sort({ createdAt: -1 })
      .lean();

    const materials = rawMaterials.map((m) => {
      const sub = m.subject_id as unknown as {
        _id?: unknown;
        subject_name?: string;
      } | null;
      const top = m.topic_id as unknown as {
        _id?: unknown;
        topic_name?: string;
      } | null;
      const uploader = m.uploaded_by as unknown as {
        _id?: unknown;
        name?: string;
        email?: string;
      } | null;

      return {
        _id: String(m._id),
        title: m.title,
        subject_id: sub?._id ? String(sub._id) : String(m.subject_id),
        subject_name: sub?.subject_name || "",
        topic_id: top?._id ? String(top._id) : m.topic_id ? String(m.topic_id) : null,
        topic_name: top?.topic_name || "",
        file_name: m.file_name,
        file_size: m.file_size,
        mime_type: m.mime_type,
        uploaded_by: uploader?._id
          ? {
              _id: String(uploader._id),
              name: uploader.name || "",
              email: uploader.email || "",
            }
          : null,
        createdAt: m.createdAt ? new Date(m.createdAt).toISOString() : "",
      };
    });

    return NextResponse.json({
      success: true,
      materials,
    });
  } catch (error) {
    console.error("GET /api/materials error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải danh sách tài liệu." },
      { status: 500 },
    );
  }
}
