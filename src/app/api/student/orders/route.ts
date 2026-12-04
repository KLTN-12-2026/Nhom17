import { NextResponse } from "next/server";
import { checkApiAuthorization } from "@/lib/auth-guards";
import { getStudentOrders } from "@/lib/order-queries";

export async function GET() {
  const { user, errorResponse } = await checkApiAuthorization(["student"]);
  if (errorResponse) return errorResponse;

  try {
    return NextResponse.json({
      success: true,
      orders: await getStudentOrders(user.id),
    });
  } catch (error) {
    console.error("Lỗi khi tải danh sách đơn hàng:", error);
    return NextResponse.json(
      { success: false, message: "Không thể tải danh sách đơn hàng." },
      { status: 500 },
    );
  }
}
