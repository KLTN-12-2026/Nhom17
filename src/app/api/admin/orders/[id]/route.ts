import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { connectDB } from "@/lib/db";
import { ensureLearningProgressForOrder } from "@/lib/admin-orders";
import { notifyRoadmapEnrollment } from "@/lib/roadmap-notifications";
import { Order } from "@/models";

const patchOrderSchema = z.object({
  action: z.enum(["activate", "mark_failed"]),
});

/**
 * PATCH /api/admin/orders/[id]
 * - activate: Admin kích hoạt thủ công đơn hàng (chuyển khoản trực tiếp) -> status = "completed" + mở quyền truy cập lộ trình
 * - mark_failed: Đánh dấu đơn đang chờ là thất bại (không xóa dữ liệu giao dịch)
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { errorResponse } = await checkApiAuthorization(["admin"]);
  if (errorResponse) return errorResponse;

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json(
      { success: false, error: "ID đơn hàng không hợp lệ." },
      { status: 400 },
    );
  }

  try {
    const body = await request.json();
    const { action } = patchOrderSchema.parse(body);

    await connectDB();
    const order = await Order.findById(id);
    if (!order) {
      return NextResponse.json(
        { success: false, error: "Không tìm thấy đơn hàng." },
        { status: 404 },
      );
    }

    if (action === "activate") {
      if (order.status !== "completed") {
        order.status = "completed";
        order.paid_at = order.paid_at || new Date();
        await order.save();
      }
      await ensureLearningProgressForOrder(order.user_id, order.roadmap_id);
      await notifyRoadmapEnrollment({
        userId: order.user_id,
        roadmapId: order.roadmap_id,
        orderCode: order.order_code,
        amount: order.amount,
      });

      return NextResponse.json({
        success: true,
        message: `Đã kích hoạt thủ công đơn ${order.order_code} và mở quyền truy cập lộ trình cho học viên.`,
      });
    }

    if (order.status === "completed") {
      return NextResponse.json(
        {
          success: false,
          error:
            "Không thể chuyển đơn hàng đã thanh toán thành công sang trạng thái thất bại.",
        },
        { status: 400 },
      );
    }

    order.status = "failed";
    await order.save();

    return NextResponse.json({
      success: true,
      message: `Đã cập nhật trạng thái đơn ${order.order_code} thành Thất bại.`,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          success: false,
          error: error.issues[0]?.message || "Thao tác không hợp lệ.",
        },
        { status: 400 },
      );
    }
    console.error("Admin PATCH order error:", error);
    return NextResponse.json(
      { success: false, error: "Không thể cập nhật trạng thái đơn hàng." },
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
