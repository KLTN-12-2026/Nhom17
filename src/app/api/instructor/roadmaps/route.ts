import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { checkApiAuthorization } from "@/lib/auth-guards";
import {
  assertInstructorCanAccessSubjects,
  getApprovedSubjectIdsForUser,
} from "@/lib/specialization-guard";
import {
  getRoadmapContents,
  getRoadmapStages,
  roadmapInputSchema,
  toRoadmapContents,
  toRoadmapStages,
  validateRoadmapReferences,
} from "@/lib/roadmaps";
import { LearningProgress, Roadmap, Subject } from "@/models";
import { validateChapterPublication } from "@/lib/roadmap-chapters";
import { canAttachRoadmapUpload } from "@/lib/roadmap-files";

export async function GET() {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse || !user) return errorResponse;

  try {
    await connectDB();
    const filter: Record<string, unknown> =
      user.role === "admin"
        ? {}
        : { teacher_id: new mongoose.Types.ObjectId(user.id) };

    if (user.role === "instructor") {
      const approved = await getApprovedSubjectIdsForUser(user);
      if (approved && approved.ids.length === 0) {
        return NextResponse.json({ success: true, roadmaps: [] });
      }
      if (approved) {
        filter.subject_id = { $in: approved.ids };
      }
    }
    const roadmaps = await Roadmap.find(filter).sort({ updatedAt: -1 }).lean();
    const roadmapIds = roadmaps.map((roadmap) => roadmap._id);
    const [progressCounts, subjects] = await Promise.all([
      roadmapIds.length
        ? LearningProgress.aggregate([
            { $match: { roadmap_id: { $in: roadmapIds } } },
            { $group: { _id: "$roadmap_id", total: { $sum: 1 } } },
          ])
        : Promise.resolve([]),
      Subject.find({ _id: { $in: roadmaps.map((roadmap) => roadmap.subject_id) } })
        .select("subject_name")
        .lean(),
    ]);
    const countByRoadmap = new Map(
      progressCounts.map((item) => [String(item._id), item.total]),
    );
    const subjectNames = new Map(
      subjects.map((subject) => [String(subject._id), subject.subject_name]),
    );

    return NextResponse.json({
      success: true,
      roadmaps: roadmaps.map((roadmap) => {
        const stages = getRoadmapStages(roadmap);
        const contents = getRoadmapContents(roadmap);
        return {
          _id: String(roadmap._id),
          title: roadmap.title,
          description: roadmap.description || "",
          price: roadmap.price,
          cover_image: roadmap.cover_image || "",
          is_published: roadmap.is_published,
          chapter_unlocking: Boolean(roadmap.chapter_unlocking),
          chapter_config_locked: Boolean(roadmap.chapter_config_locked),
          subject_id: roadmap.subject_id ? String(roadmap.subject_id) : "",
          subject_name: subjectNames.get(String(roadmap.subject_id)) || "",
          stages,
          contents,
          learner_count: countByRoadmap.get(String(roadmap._id)) || 0,
          stage_count: stages.length,
          content_count: contents.length,
        };
      }),
    });
  } catch (error) {
    console.error("Lỗi khi tải danh sách lộ trình:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải danh sách lộ trình" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization([
    "instructor",
    "admin",
  ]);
  if (errorResponse) return errorResponse;

  try {
    const body: unknown = await request.json();
    const parsed = roadmapInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Dữ liệu lộ trình không hợp lệ" },
        { status: 400 },
      );
    }

    await connectDB();
    const specError = await assertInstructorCanAccessSubjects(
      user,
      [parsed.data.subject_id],
      { mode: "write" },
    );
    if (specError) return specError;
    if (parsed.data.contents.some((item) => item.resource_url && !canAttachRoadmapUpload(item.resource_url, user))) {
      return NextResponse.json({ success: false, message: "Hãy tải tệp lộ trình lên bằng tài khoản của bạn." }, { status: 400 });
    }

    const referenceError = await validateRoadmapReferences(
      parsed.data.contents,
      user,
      parsed.data.is_published,
      parsed.data.subject_id,
      parsed.data.stages.length,
    );
    if (referenceError) {
      return NextResponse.json(
        { success: false, message: referenceError },
        { status: 400 },
      );
    }

    const roadmap = new Roadmap({
      ...parsed.data,
      teacher_id: new mongoose.Types.ObjectId(user.id),
      contents: toRoadmapContents(parsed.data.contents),
      stages: toRoadmapStages(parsed.data.stages),
      chapter_unlocking: true,
      chapter_config_locked: parsed.data.is_published,
    });
    if (roadmap.is_published) {
      const error = await validateChapterPublication(roadmap.toObject(), user);
      if (error) return NextResponse.json({ success: false, message: error }, { status: 400 });
    }
    await roadmap.save();
    const roadmapData = roadmap.toObject();

    return NextResponse.json(
      { success: true, roadmap: roadmapData, message: "Đã tạo lộ trình." },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json(
        { success: false, message: "Nội dung gửi lên không phải JSON hợp lệ." },
        { status: 400 },
      );
    }
    console.error("Lỗi khi tạo lộ trình:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tạo lộ trình. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}
