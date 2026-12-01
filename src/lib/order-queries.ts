import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { Order, Roadmap } from "@/models";

export async function getStudentOrders(userId: string) {
  await connectDB();
  const orders = await Order.find({
    user_id: new mongoose.Types.ObjectId(userId),
  })
    .sort({ createdAt: -1 })
    .lean();

  if (orders.length === 0) return [];

  const roadmaps = await Roadmap.find({
    _id: { $in: orders.map((order) => order.roadmap_id) },
  })
    .select("title cover_image")
    .lean();
  const roadmapMap = new Map(
    roadmaps.map((roadmap) => [String(roadmap._id), roadmap]),
  );

  return orders.map((order) => {
    const roadmap = roadmapMap.get(String(order.roadmap_id));
    return {
      id: String(order._id),
      order_code: order.order_code,
      roadmap_id: String(order.roadmap_id),
      roadmap_title: roadmap?.title || "Lộ trình học",
      amount: order.amount,
      payment_method: order.payment_method,
      status: order.status,
      created_at: order.createdAt.toISOString(),
      paid_at: order.paid_at ? new Date(order.paid_at).toISOString() : null,
    };
  });
}

export async function getOrderForStudent(orderId: string, userId: string) {
  await connectDB();
  const order = await Order.findOne({
    _id: new mongoose.Types.ObjectId(orderId),
    user_id: new mongoose.Types.ObjectId(userId),
  }).lean();

  if (!order) return null;

  const roadmap = await Roadmap.findById(order.roadmap_id)
    .select("title cover_image")
    .lean();

  return {
    id: String(order._id),
    order_code: order.order_code,
    roadmap_id: String(order.roadmap_id),
    roadmap_title: roadmap?.title || "Lộ trình học",
    cover_image: roadmap?.cover_image || "",
    amount: order.amount,
    payment_method: order.payment_method,
    status: order.status,
    created_at: order.createdAt.toISOString(),
    paid_at: order.paid_at ? new Date(order.paid_at).toISOString() : null,
  };
}
