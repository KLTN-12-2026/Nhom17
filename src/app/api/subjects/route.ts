import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Subject } from "@/models";

export async function GET() {
  try {
    await connectDB();
    const subjects = await Subject.find({})
      .select("subject_name description is_locked")
      .sort({ subject_name: 1 })
      .lean();

    return NextResponse.json({
      success: true,
      subjects: subjects.map((s) => ({
        _id: String(s._id),
        subject_name: s.subject_name,
        description: s.description || "",
        is_locked: Boolean(s.is_locked),
      })),
    });
  } catch (error) {
    console.error("GET /api/subjects error:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải danh sách môn học." },
      { status: 500 },
    );
  }
}
