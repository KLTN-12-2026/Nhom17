import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth-guards";
import RoleDashboardShell from "@/components/dashboard/role-dashboard-shell";
import { connectDB } from "@/lib/db";
import {
  User,
  Question,
  Exam,
  ExamRoom,
  ExamAttempt,
  Order,
  Subject,
  Topic,
} from "@/models";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/auth/login?callbackUrl=/admin");
  }

  if (user.role !== "admin") {
    redirect("/unauthorized");
  }

  await connectDB();

  const [
    totalUsers,
    studentCount,
    instructorCount,
    adminCount,
    totalQuestions,
    totalExams,
    publishedExamsCount,
    activeRoomsCount,
    totalAttempts,
    revenueResult,
    totalSubjects,
    totalTopics,
    recentUsers,
  ] = await Promise.all([
    User.countDocuments({ is_deleted: { $ne: true } }),
    User.countDocuments({ role: "student", is_deleted: { $ne: true } }),
    User.countDocuments({ role: "instructor", is_deleted: { $ne: true } }),
    User.countDocuments({ role: "admin", is_deleted: { $ne: true } }),
    Question.countDocuments(),
    Exam.countDocuments(),
    Exam.countDocuments({ is_published: true }),
    ExamRoom.countDocuments({ status: "in_progress" }),
    ExamAttempt.countDocuments(),
    Order.aggregate([
      { $match: { status: "completed" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    Subject.countDocuments(),
    Topic.countDocuments(),
    User.find({ is_deleted: { $ne: true } })
      .select("name email role status createdAt")
      .sort({ createdAt: -1 })
      .limit(6)
      .lean(),
  ]);

  const totalRevenue = revenueResult[0]?.total ?? 0;

  const studentPct = totalUsers > 0 ? Math.round((studentCount / totalUsers) * 100) : 0;
  const instructorPct = totalUsers > 0 ? Math.round((instructorCount / totalUsers) * 100) : 0;
  const adminPct = totalUsers > 0 ? Math.round((adminCount / totalUsers) * 100) : 0;

  return (
    <RoleDashboardShell
      user={user}
      title="Tổng Quan Quản Trị"
      hideRoleSubtitle
    >
      {/* 1. 4 Thẻ KPI Tổng Quan Gọn Rõ */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-4 sm:p-5 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Tổng Tài Khoản
            </span>
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
            {totalUsers.toLocaleString("vi-VN")}
          </div>
          <p className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 truncate">
            {studentCount} học viên • {instructorCount} giảng viên • {adminCount} quản trị
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-4 sm:p-5 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Ngân Hàng Câu Hỏi
            </span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
              </svg>
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
            {totalQuestions.toLocaleString("vi-VN")}
          </div>
          <p className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 truncate">
            {totalSubjects} môn học • {totalTopics} chủ đề
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-4 sm:p-5 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Đề Thi &amp; Phòng Live
            </span>
            <div className="w-8 h-8 rounded-lg bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
              </svg>
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
            {totalExams.toLocaleString("vi-VN")}
          </div>
          <p className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 truncate">
            {publishedExamsCount} đề xuất bản • {activeRoomsCount} phòng đang thi
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-4 sm:p-5 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Lượt Thi &amp; Doanh Thu
            </span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
              </svg>
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
            {totalAttempts.toLocaleString("vi-VN")}
          </div>
          <p className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 text-xs text-emerald-600 dark:text-emerald-400 font-medium truncate">
            Doanh thu: {totalRevenue.toLocaleString("vi-VN")} ₫
          </p>
        </div>
      </div>

      {/* 2. Tài Khoản Gần Đây & Cơ Cấu Người Dùng */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-5 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Tài Khoản Đăng Ký Gần Đây
              </h2>
              <Link
                href="/admin/users"
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 hover:underline whitespace-nowrap"
              >
                Quản lý tất cả &rarr;
              </Link>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-400 uppercase tracking-wider font-semibold text-[11px]">
                    <th className="py-2.5 px-2.5">Học Viên / Giảng Viên</th>
                    <th className="py-2.5 px-2.5 whitespace-nowrap">Vai Trò</th>
                    <th className="py-2.5 px-2.5 whitespace-nowrap">Trạng Thái</th>
                    <th className="py-2.5 px-2.5 whitespace-nowrap text-right">Ngày Tạo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {recentUsers.map((u) => {
                    const roleStyles = {
                      admin: "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800",
                      instructor: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800",
                      student: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800",
                    };

                    const roleLabels = {
                      admin: "Admin",
                      instructor: "Giảng viên",
                      student: "Học viên",
                    };

                    const createdDate = u.createdAt
                      ? new Date(u.createdAt).toLocaleDateString("vi-VN", {
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                        })
                      : "Mới đây";

                    const isActive = u.status !== "disabled";

                    return (
                      <tr key={String(u._id)} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors">
                        <td className="py-2.5 px-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold text-xs shrink-0">
                              {u.name?.charAt(0).toUpperCase() || "U"}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-white text-xs sm:text-sm truncate max-w-[170px]">
                                {u.name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                                {u.email}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-semibold ${
                              roleStyles[u.role as keyof typeof roleStyles] || roleStyles.student
                            }`}
                          >
                            {roleLabels[u.role as keyof typeof roleLabels] || u.role}
                          </span>
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                          {isActive ? (
                            <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium text-xs">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                              Hoạt động
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-medium text-xs">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                              Đã khóa
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-slate-500 dark:text-slate-400 font-medium text-xs whitespace-nowrap text-right">
                          {createdDate}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-5 shadow-2xs flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white mb-4">
              Cơ Cấu Người Dùng
            </h2>

            <div className="h-2.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex mb-5 gap-0.5">
              <div style={{ width: `${studentPct}%` }} className="bg-emerald-500 rounded-full" />
              <div style={{ width: `${instructorPct}%` }} className="bg-blue-500 rounded-full" />
              <div style={{ width: `${adminPct}%` }} className="bg-indigo-600 rounded-full" />
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 text-xs">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">Học viên</span>
                </div>
                <span className="font-bold text-slate-900 dark:text-white">
                  {studentCount} <span className="text-emerald-600 dark:text-emerald-400 font-semibold">({studentPct}%)</span>
                </span>
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 text-xs">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-500 shrink-0" />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">Giảng viên</span>
                </div>
                <span className="font-bold text-slate-900 dark:text-white">
                  {instructorCount} <span className="text-blue-600 dark:text-blue-400 font-semibold">({instructorPct}%)</span>
                </span>
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 text-xs">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 shrink-0" />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">Quản trị viên</span>
                </div>
                <span className="font-bold text-slate-900 dark:text-white">
                  {adminCount} <span className="text-indigo-600 dark:text-indigo-400 font-semibold">({adminPct}%)</span>
                </span>
              </div>
            </div>
          </div>

          <Link
            href="/admin/subjects"
            className="mt-5 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center justify-between"
          >
            <span>Xem danh mục môn học ({totalSubjects} môn)</span>
            <span>&rarr;</span>
          </Link>
        </div>
      </div>
    </RoleDashboardShell>
  );
}
