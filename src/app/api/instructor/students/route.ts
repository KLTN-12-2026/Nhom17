import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { User } from "@/models";

/**
 * GET /api/instructor/students
 * Lấy danh sách học viên đang hoạt động để giáo viên mời vào phòng thi
 */
export async function GET() {
  const { errorResponse } = await checkApiAuthorization(["instructor", "admin"]);
  if (errorResponse) return errorResponse;

  try {
    await connectDB();

    const students = await User.find({
      role: "student",
      is_locked: { $ne: true },
      is_deleted: { $ne: true },
    })
      .select("_id name email")
      .sort({ name: 1 })
      .lean();

    return NextResponse.json({
      success: true,
      students: students.map((s) => ({
        _id: String(s._id),
        name: s.name,
        email: s.email,
      })),
    });
  } catch (error) {
    console.error("Lỗi lấy danh sách học viên:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải danh sách học viên." },
      { status: 500 }
    );
  }
}
