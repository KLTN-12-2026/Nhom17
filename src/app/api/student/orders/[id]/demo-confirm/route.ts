import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { completePendingOrder } from "@/lib/sepay";
import { Order } from "@/models";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { user, errorResponse } = await checkApiAuthorization(["student"]);
  if (errorResponse) return errorResponse;

  const isDemoAllowed =
    process.env.NODE_ENV !== "production" &&
    process.env.ROADMAP_DEMO_PAYMENTS === "true";
  if (!isDemoAllowed) {
    return NextResponse.json(
      {
        success: false,
        message: "Chức năng xác nhận thanh toán mô phỏng đang tắt.",
      },
      { status: 403 },
    );
  }

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json(
      { success: false, message: "Mã đơn hàng không hợp lệ." },
      { status: 400 },
    );
  }

  try {
    await connectDB();
    const order = await Order.findOne({
      _id: new mongoose.Types.ObjectId(id),
      user_id: new mongoose.Types.ObjectId(user.id),
    });

    if (!order) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy đơn hàng." },
        { status: 404 },
      );
    }

    if (order.status !== "pending" && order.status !== "completed") {
      return NextResponse.json(
        {
          success: false,
          message: `Đơn hàng đang ở trạng thái ${order.status}, không thể xác nhận.`,
        },
        { status: 409 },
      );
    }

    await completePendingOrder(order);

    return NextResponse.json({
      success: true,
      message: "Đã xác nhận thanh toán mô phỏng và mở khóa lộ trình.",
    });
  } catch (error) {
    console.error("Lỗi xác nhận thanh toán mô phỏng:", error);
    return NextResponse.json(
      { success: false, message: "Không thể xác nhận thanh toán." },
      { status: 500 },
    );
  }
}
