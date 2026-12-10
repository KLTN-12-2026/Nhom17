import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { checkApiAuthorization } from "@/lib/auth-guards";
import {
  getRoadmapContents,
  getRoadmapStages,
  validateRoadmapReferences,
} from "@/lib/roadmaps";
import { LearningProgress, Order, Roadmap, Subject } from "@/models";
import { z } from "zod";
import { validateChapterPublication } from "@/lib/roadmap-chapters";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  try {
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: "ID lộ trình không hợp lệ." },
        { status: 400 },
      );
    }
    const body: unknown = await request.json();
    const parsedBody = z
      .object({ is_published: z.boolean() })
      .safeParse(body);
    if (!parsedBody.success) {
      return NextResponse.json(
        { success: false, message: "Trạng thái xuất bản không hợp lệ." },
        { status: 400 },
      );
    }
    const isPublished = parsedBody.data.is_published;

    await connectDB();
    const filter: Record<string, unknown> = { _id: id };
    if (user.role !== "admin") filter.teacher_id = user.id;
    const roadmap = await Roadmap.findOne(filter);
    if (!roadmap) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy lộ trình hoặc bạn không có quyền cập nhật." },
        { status: 404 },
      );
    }

    if (!isPublished) {
      const [hasLearners, hasOrders] = await Promise.all([
        LearningProgress.exists({ roadmap_id: roadmap._id }),
        Order.exists({
          roadmap_id: roadmap._id,
          status: { $in: ["pending", "completed"] },
        }),
      ]);
      if (hasLearners || hasOrders) {
        return NextResponse.json(
          {
            success: false,
            message:
              "Không thể chuyển lộ trình về bản nháp khi đã có học viên tham gia hoặc đơn hàng.",
          },
          { status: 409 },
        );
      }
    }

    if (isPublished) {
      const subjectDoc = await Subject.findById(roadmap.subject_id)
        .select("is_locked")
        .lean();
      if (subjectDoc?.is_locked) {
        return NextResponse.json(
          {
            success: false,
            message: "Môn học của lộ trình đã bị Admin khóa, không thể xuất bản.",
          },
          { status: 403 },
        );
      }

      const storedRoadmap = roadmap.toObject();
      const stages = getRoadmapStages(storedRoadmap);
      const contents = getRoadmapContents(storedRoadmap);
      const validationError = await validateRoadmapReferences(
        contents.map((content) => ({
          _id: content._id ? String(content._id) : undefined,
          content_type: content.content_type,
          title: content.title,
          order: content.order,
          exam_id: content.exam_id ? String(content.exam_id) : undefined,
          topic_id: content.topic_id ? String(content.topic_id) : undefined,
          study_material_id: content.study_material_id ? String(content.study_material_id) : undefined,
          required: content.required !== false,
          resource_url: content.resource_url || "",
          file_name: content.file_name || "",
        })),
        user,
        true,
        String(roadmap.subject_id),
        stages.length,
      );
      if (validationError) {
        return NextResponse.json(
          { success: false, message: validationError },
          { status: 400 },
        );
      }
      if (roadmap.chapter_unlocking) {
        const error = await validateChapterPublication(storedRoadmap, user);
        if (error) return NextResponse.json({ success: false, message: error }, { status: 400 });
      }
    }

    const updateResult = await Roadmap.updateOne({ ...filter, updatedAt: roadmap.updatedAt }, {
      $set: {
        is_published: isPublished,
        ...(isPublished && roadmap.chapter_unlocking ? { chapter_config_locked: true } : {}),
      },
    });
    if (updateResult.matchedCount === 0) {
      return NextResponse.json(
        { success: false, message: "Lộ trình vừa thay đổi. Vui lòng tải lại trước khi xuất bản." },
        { status: 409 },
      );
    }

    return NextResponse.json({
      success: true,
      is_published: isPublished,
      message: isPublished ? "Đã xuất bản lộ trình." : "Đã chuyển lộ trình về bản nháp.",
    });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json(
        { success: false, message: "Nội dung gửi lên không phải JSON hợp lệ." },
        { status: 400 },
      );
    }
    console.error("Lỗi khi cập nhật trạng thái lộ trình:", error);
    return NextResponse.json(
      { success: false, message: "Không thể cập nhật trạng thái lộ trình." },
      { status: 500 },
    );
  }
}
