import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { safeDeleteStudyMaterialFile } from "@/lib/material-files";
import { assertInstructorCanAccessSubjects } from "@/lib/specialization-guard";
import { Roadmap, Subject, Topic } from "@/models";
import { StudyMaterial } from "@/models/StudyMaterial";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse || !user) return errorResponse;

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json(
      { success: false, message: "ID tài liệu không hợp lệ." },
      { status: 400 },
    );
  }

  try {
    await connectDB();
    const material = await StudyMaterial.findById(id);
    if (!material) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy tài liệu cần xóa." },
        { status: 404 },
      );
    }

    if (user.role !== "admin" && String(material.uploaded_by) !== user.id) {
      return NextResponse.json(
        {
          success: false,
          message: "Bạn không có quyền xóa tài liệu do giảng viên khác tải lên.",
        },
        { status: 403 },
      );
    }

    const specializationError = await assertInstructorCanAccessSubjects(user, [material.subject_id]);
    if (specializationError) return specializationError;

    const [subject, topic] = await Promise.all([
      Subject.findById(material.subject_id).select("is_locked").lean(),
      material.topic_id
        ? Topic.findById(material.topic_id).select("is_locked").lean()
        : Promise.resolve(null),
    ]);

    if (subject?.is_locked || topic?.is_locked) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Môn học hoặc chuyên đề đang bị Admin khóa, không thể xóa tài liệu.",
        },
        { status: 403 },
      );
    }
    if (await Roadmap.exists({ chapter_config_locked: true, "stages.contents.study_material_id": material._id })) {
      return NextResponse.json({ success: false, message: "Tài liệu đang được dùng trong lộ trình đã xuất bản." }, { status: 409 });
    }

    await StudyMaterial.findByIdAndDelete(id);
    await safeDeleteStudyMaterialFile(material.stored_name);

    return NextResponse.json({
      success: true,
      message: "Đã xóa tài liệu thành công!",
    });
  } catch (error) {
    console.error("DELETE /api/instructor/materials/[id] error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể xóa tài liệu." },
      { status: 500 },
    );
  }
}
