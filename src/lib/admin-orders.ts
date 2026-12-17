import { connectDB } from "@/lib/db";
import { LearningProgress, Order, Roadmap, User } from "@/models";

export interface AdminOrderItem {
  id: string;
  order_code: string;
  user_id: string;
  student_name: string;
  student_email: string;
  roadmap_id: string;
  roadmap_title: string;
  teacher_id: string;
  teacher_name: string;
  amount: number;
  payment_method: "momo" | "vnpay" | "banking" | "free";
  status: "pending" | "completed" | "failed" | "cancelled";
  paid_at: string | null;
  created_at: string;
  has_access: boolean;
}

export interface AdminStudentOption {
  id: string;
  name: string;
  email: string;
}

export interface AdminRoadmapOption {
  id: string;
  title: string;
  price: number;
  teacher_id: string;
  teacher_name: string;
}

export interface AdminTeacherOption {
  id: string;
  name: string;
  email: string;
}

export interface AdminOrdersPayload {
  orders: AdminOrderItem[];
  students: AdminStudentOption[];
  roadmaps: AdminRoadmapOption[];
  teachers: AdminTeacherOption[];
}

export async function ensureLearningProgressForOrder(
  userId: unknown,
  roadmapId: unknown,
) {
  await LearningProgress.updateOne(
    { user_id: userId, roadmap_id: roadmapId },
    {
      $setOnInsert: {
        user_id: userId,
        roadmap_id: roadmapId,
        completion_percentage: 0,
        completed_content_ids: [],
        last_activity_at: new Date(),
      },
    },
    { upsert: true },
  );
}

export async function getAdminOrdersPayload(): Promise<AdminOrdersPayload> {
  await connectDB();

  const [rawOrders, rawStudents, rawRoadmaps, rawProgress] = await Promise.all([
    Order.find({}).sort({ createdAt: -1 }).lean(),
    User.find({ role: "student", is_deleted: { $ne: true } })
      .select("name email")
      .sort({ name: 1 })
      .lean(),
    Roadmap.find({}).select("title price teacher_id").sort({ title: 1 }).lean(),
    LearningProgress.find({}).select("user_id roadmap_id").lean(),
  ]);

  const userIds = Array.from(
    new Set(rawOrders.map((o) => String(o.user_id))),
  );
  const missingUserDocs =
    userIds.length > 0
      ? await User.find({ _id: { $in: userIds } })
          .select("name email")
          .lean()
      : [];

  const userMap = new Map<string, { name: string; email: string }>();
  for (const s of rawStudents) {
    userMap.set(String(s._id), { name: s.name, email: s.email });
  }
  for (const u of missingUserDocs) {
    userMap.set(String(u._id), { name: u.name, email: u.email });
  }

  const teacherIds = Array.from(
    new Set(
      rawRoadmaps
        .map((r) => (r.teacher_id ? String(r.teacher_id) : ""))
        .filter(Boolean),
    ),
  );
  const teacherDocs =
    teacherIds.length > 0
      ? await User.find({ _id: { $in: teacherIds } })
          .select("name email")
          .sort({ name: 1 })
          .lean()
      : [];
  const teacherMap = new Map<string, { name: string; email: string }>();
  for (const t of teacherDocs) {
    teacherMap.set(String(t._id), { name: t.name, email: t.email });
  }

  const roadmapMap = new Map<
    string,
    { title: string; price: number; teacher_id: string; teacher_name: string }
  >();
  for (const r of rawRoadmaps) {
    const tid = r.teacher_id ? String(r.teacher_id) : "";
    const teacher = tid ? teacherMap.get(tid) : undefined;
    roadmapMap.set(String(r._id), {
      title: r.title,
      price: r.price,
      teacher_id: tid,
      teacher_name: teacher?.name || "Giảng viên",
    });
  }

  const accessSet = new Set<string>();
  for (const p of rawProgress) {
    accessSet.add(`${String(p.user_id)}:${String(p.roadmap_id)}`);
  }

  const orders: AdminOrderItem[] = rawOrders.map((order) => {
    const uid = String(order.user_id);
    const rid = String(order.roadmap_id);
    const student = userMap.get(uid);
    const roadmap = roadmapMap.get(rid);
    return {
      id: String(order._id),
      order_code: order.order_code,
      user_id: uid,
      student_name: student?.name || "Học viên không xác định",
      student_email: student?.email || "",
      roadmap_id: rid,
      roadmap_title: roadmap?.title || "Lộ trình không tồn tại",
      teacher_id: roadmap?.teacher_id || "",
      teacher_name: roadmap?.teacher_name || "Giảng viên",
      amount: order.amount,
      payment_method: order.payment_method,
      status: order.status,
      paid_at: order.paid_at ? new Date(order.paid_at).toISOString() : null,
      created_at: new Date(order.createdAt).toISOString(),
      has_access: accessSet.has(`${uid}:${rid}`),
    };
  });

  const students: AdminStudentOption[] = rawStudents.map((s) => ({
    id: String(s._id),
    name: s.name,
    email: s.email,
  }));

  const roadmaps: AdminRoadmapOption[] = rawRoadmaps.map((r) => {
    const tid = r.teacher_id ? String(r.teacher_id) : "";
    return {
      id: String(r._id),
      title: r.title,
      price: r.price,
      teacher_id: tid,
      teacher_name: (tid ? teacherMap.get(tid)?.name : "") || "Giảng viên",
    };
  });

  const teachers: AdminTeacherOption[] = teacherDocs.map((t) => ({
    id: String(t._id),
    name: t.name,
    email: t.email,
  }));

  return { orders, students, roadmaps, teachers };
}
