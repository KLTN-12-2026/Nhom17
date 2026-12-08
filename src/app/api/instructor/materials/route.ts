import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import {
  safeDeleteStudyMaterialFile,
  saveStudyMaterialFile,
  StudyMaterialFileError,
} from "@/lib/material-files";
import { Subject, Topic } from "@/models";
import { StudyMaterial } from "@/models/StudyMaterial";

export async function POST(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse || !user) return errorResponse;

  let storedFileName = "";

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const rawTitle = String(formData.get("title") || "").trim();
    const subjectId = String(formData.get("subject_id") || "").trim();
    const topicId = String(formData.get("topic_id") || "").trim();

    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, message: "Vui lòng chọn tệp tài liệu cần tải lên." },
        { status: 400 },
      );
    }

    if (!subjectId || !mongoose.Types.ObjectId.isValid(subjectId)) {
      return NextResponse.json(
        { success: false, message: "ID môn học không hợp lệ." },
        { status: 400 },
      );
    }

    if (topicId && !mongoose.Types.ObjectId.isValid(topicId)) {
      return NextResponse.json(
        { success: false, message: "ID chuyên đề không hợp lệ." },
        { status: 400 },
      );
    }

    await connectDB();

    const subject = await Subject.findById(subjectId).lean();
    if (!subject) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy môn học." },
        { status: 404 },
      );
    }

    if (subject.is_locked) {
      return NextResponse.json(
        {
          success: false,
          message: "Môn học này đã bị Admin khóa, không thể tải tài liệu lên.",
        },
        { status: 403 },
      );
    }

    if (topicId) {
      const topic = await Topic.findById(topicId).lean();
      if (!topic || String(topic.subject_id) !== subjectId) {
        return NextResponse.json(
          {
            success: false,
            message: "Chuyên đề không tồn tại hoặc không thuộc môn học đã chọn.",
          },
          { status: 400 },
        );
      }

      if (topic.is_locked) {
        return NextResponse.json(
          {
            success: false,
            message: "Chuyên đề này đã bị Admin khóa, không thể tải tài liệu lên.",
          },
          { status: 403 },
        );
      }

      if (
        user.role !== "admin" &&
        topic.created_by &&
        String(topic.created_by) !== user.id
      ) {
        return NextResponse.json(
          {
            success: false,
            message:
              "Bạn chỉ được tải tài liệu lên chuyên đề trong phạm vi quản lý của mình.",
          },
          { status: 403 },
        );
      }
    } else if (
      user.role !== "admin" &&
      subject.created_by &&
      String(subject.created_by) !== user.id
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Bạn chỉ được tải tài liệu chung lên môn học trong phạm vi quản lý của mình.",
        },
        { status: 403 },
      );
    }

    const saved = await saveStudyMaterialFile(file);
    storedFileName = saved.stored_name;

    const title = rawTitle || saved.file_name;
    const material = await StudyMaterial.create({
      title: title.slice(0, 200),
      subject_id: new mongoose.Types.ObjectId(subjectId),
      topic_id: topicId ? new mongoose.Types.ObjectId(topicId) : null,
      file_name: saved.file_name,
      stored_name: saved.stored_name,
      file_size: saved.file_size,
      mime_type: saved.mime_type,
      uploaded_by: new mongoose.Types.ObjectId(user.id),
    });

    return NextResponse.json(
      {
        success: true,
        message: "Tải lên tài liệu thành công!",
        material_id: String(material._id),
      },
      { status: 201 },
    );
  } catch (error) {
    if (storedFileName) {
      await safeDeleteStudyMaterialFile(storedFileName);
    }
    if (error instanceof StudyMaterialFileError) {
      return NextResponse.json(
        { success: false, message: error.message },
        { status: 400 },
      );
    }
    console.error("POST /api/instructor/materials error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải tài liệu lên máy chủ." },
      { status: 500 },
    );
  }
}
