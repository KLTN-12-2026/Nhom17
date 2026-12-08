import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import {
  ensureLearningProgressForOrder,
  getAdminOrdersPayload,
} from "@/lib/admin-orders";
import { Order, Roadmap, User } from "@/models";

const manualDirectOrderSchema = z.object({
  user_id: z.string().trim().min(1, "Vui lòng chọn học viên."),
  roadmap_id: z.string().trim().min(1, "Vui lòng chọn lộ trình."),
  amount: z.coerce.number().min(0, "Số tiền không được âm.").optional(),
  order_code: z.string().trim().max(40).optional(),
});

function generateManualOrderCode() {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `ADM${ts}${rand}`;
}

export async function GET() {
  const { errorResponse } = await checkApiAuthorization(["admin"]);
  if (errorResponse) return errorResponse;

  try {
    const payload = await getAdminOrdersPayload();
    return NextResponse.json({
      success: true,
      ...payload,
    });
  } catch (error) {
    console.error("Admin GET orders error:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Không thể tải danh sách giao dịch và doanh thu.",
      },
      { status: 500 },
    );
  }
}

/**
 * POST /api/admin/orders
 * Ghi nhận giao dịch chuyển khoản trực tiếp và kích hoạt ngay quyền truy cập lộ trình cho học viên.
 */
export async function POST(request: Request) {
  const { errorResponse } = await checkApiAuthorization(["admin"]);
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = manualDirectOrderSchema.parse(body);

    if (
      !mongoose.Types.ObjectId.isValid(parsed.user_id) ||
      !mongoose.Types.ObjectId.isValid(parsed.roadmap_id)
    ) {
      return NextResponse.json(
        { success: false, error: "ID học viên hoặc lộ trình không hợp lệ." },
        { status: 400 },
      );
    }

    await connectDB();

    const [student, roadmap] = await Promise.all([
      User.findById(parsed.user_id).select("name email role").lean(),
      Roadmap.findById(parsed.roadmap_id).select("title price").lean(),
    ]);

    if (!student) {
      return NextResponse.json(
        { success: false, error: "Không tìm thấy học viên." },
        { status: 404 },
      );
    }
    if (!roadmap) {
      return NextResponse.json(
        { success: false, error: "Không tìm thấy lộ trình học." },
        { status: 404 },
      );
    }

    const orderCode =
      parsed.order_code && parsed.order_code.trim().length > 0
        ? parsed.order_code.trim().toUpperCase()
        : generateManualOrderCode();

    const duplicate = await Order.findOne({ order_code: orderCode })
      .select("_id")
      .lean();
    if (duplicate) {
      return NextResponse.json(
        {
          success: false,
          error: `Mã đơn hàng ${orderCode} đã tồn tại trong hệ thống.`,
        },
        { status: 409 },
      );
    }

    const amount =
      typeof parsed.amount === "number" && !Number.isNaN(parsed.amount)
        ? parsed.amount
        : roadmap.price;

    const now = new Date();
    const order = await Order.create({
      user_id: student._id,
      roadmap_id: roadmap._id,
      order_code: orderCode,
      amount,
      payment_method: amount <= 0 ? "free" : "banking",
      status: "completed",
      paid_at: now,
    });

    await ensureLearningProgressForOrder(student._id, roadmap._id);

    return NextResponse.json(
      {
        success: true,
        message: `Đã ghi nhận giao dịch ${order.order_code} và kích hoạt lộ trình "${roadmap.title}" cho ${student.name}.`,
        order_id: String(order._id),
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          success: false,
          error: error.issues[0]?.message || "Dữ liệu tạo đơn không hợp lệ.",
        },
        { status: 400 },
      );
    }
    console.error("Admin POST order error:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Không thể ghi nhận giao dịch chuyển khoản trực tiếp.",
      },
      { status: 500 },
    );
  }
}

export async function DELETE() {
  return NextResponse.json(
    {
      success: false,
      error:
        "Lịch sử giao dịch tiền tệ không được phép xóa khỏi cơ sở dữ liệu.",
    },
    { status: 403 },
  );
}
