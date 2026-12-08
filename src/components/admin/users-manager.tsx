"use client";

import React, { useState, useTransition, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getAdminUserProfileHref } from "@/lib/admin-links";

export interface ManagedUser {
  _id: string;
  name: string;
  email: string;
  phone_number?: string;
  role: "admin" | "instructor" | "student";
  status: "active" | "disabled";
  is_active?: boolean;
  is_deleted?: boolean;
  deleted_at?: string | null;
  locked_at?: string | null;
  specializations?: string[];
  createdAt?: string | Date;
  updatedAt?: string;
}

interface UsersManagerProps {
  initialUsers: ManagedUser[];
  initialTrashUsers?: ManagedUser[];
  initialTab?: "users" | "trash";
  currentAdminId: string;
}

const emptyUsers: ManagedUser[] = [];

export default function UsersManager({
  initialUsers,
  initialTrashUsers = emptyUsers,
  initialTab = "users",
  currentAdminId,
}: UsersManagerProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // Tabs: danh sách thường và thùng rác
  const [activeTab, setActiveTab] = useState<"users" | "trash">(initialTab);

  // Danh sách và bộ lọc
  const [lastServerLists, setLastServerLists] = useState({ initialUsers, initialTrashUsers });
  const [confirmedMoves, setConfirmedMoves] = useState<Record<string, ManagedUser>>({});
  if (lastServerLists.initialUsers !== initialUsers || lastServerLists.initialTrashUsers !== initialTrashUsers) {
    setLastServerLists({ initialUsers, initialTrashUsers });
    const serverUsers = new Map([...initialUsers, ...initialTrashUsers].map((user) => [user._id, user]));
    setConfirmedMoves((moves) => Object.fromEntries(
      Object.entries(moves).filter(([id, moved]) => {
        const user = serverUsers.get(id);
        if (user?.updatedAt && moved.updatedAt && user.updatedAt >= moved.updatedAt) return false;
        return !user || user.is_deleted !== moved.is_deleted || user.status !== moved.status ||
          user.deleted_at !== moved.deleted_at || user.locked_at !== moved.locked_at;
      }),
    ));
  }

  const { users, trashUsers } = useMemo(() => {
    const moves = Object.values(confirmedMoves);
    return {
      users: [
        ...moves.filter((user) => !user.is_deleted),
        ...initialUsers.filter((user) => !confirmedMoves[user._id]),
      ],
      trashUsers: [
        ...moves.filter((user) => user.is_deleted),
        ...initialTrashUsers.filter((user) => !confirmedMoves[user._id]),
      ],
    };
  }, [confirmedMoves, initialUsers, initialTrashUsers]);
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [trashSearchQuery, setTrashSearchQuery] = useState("");
  const [restoringId, setRestoringId] = useState<string | null>(null);

  // State Toast thông báo
  const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // State Modal Thêm mới
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: "",
    email: "",
    phone_number: "",
    password: "",
    role: "student" as "admin" | "instructor" | "student",
    status: "active" as "active" | "disabled",
  });
  const [createLoading, setCreateLoading] = useState(false);
  const [createError, setCreateError] = useState("");

  // State Modal Chỉnh sửa / Phân quyền
  const [editingUser, setEditingUser] = useState<ManagedUser | null>(null);
  const [editForm, setEditForm] = useState({
    name: "",
    phone_number: "",
    password: "",
    role: "student" as "admin" | "instructor" | "student",
    status: "active" as "active" | "disabled",
  });
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState("");

  // State Modal Xác nhận Xóa
  const [deletingUser, setDeletingUser] = useState<ManagedUser | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  // Hiển thị Toast tự tắt sau 3.5 giây
  const showToast = (type: "success" | "error", message: string) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast(null);
    }, 3500);
  };


  // Lọc danh sách người dùng phía Client
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const q = searchQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone_number && u.phone_number.includes(q));

      const matchRole = roleFilter === "all" || u.role === roleFilter;
      const matchStatus = statusFilter === "all" || u.status === statusFilter;

      return matchSearch && matchRole && matchStatus;
    });
  }, [users, searchQuery, roleFilter, statusFilter]);

  // Thống kê nhanh
  const stats = useMemo(() => {
    const student = users.filter((u) => u.role === "student").length;
    const instructor = users.filter((u) => u.role === "instructor").length;
    const admin = users.filter((u) => u.role === "admin").length;
    const active = users.filter((u) => u.status === "active").length;
    const disabled = users.filter((u) => u.status === "disabled").length;
    return { student, instructor, admin, active, disabled, total: users.length };
  }, [users]);

  const filteredTrashUsers = useMemo(() => {
    const q = trashSearchQuery.toLowerCase().trim();
    return trashUsers.filter((u) => {
      return (
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone_number && u.phone_number.includes(q))
      );
    });
  }, [trashUsers, trashSearchQuery]);

  // Khôi phục tài khoản từ thùng rác (PATCH action: "restore")
  const handleRestoreUser = async (u: ManagedUser, unlock: boolean) => {
    setRestoringId(u._id);
    try {
      const res = await fetch(`/api/admin/users/${u._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", unlock }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Không thể khôi phục tài khoản");
      }
      if (data.user?._id !== u._id || data.user.is_deleted !== false) {
        throw new Error("Máy chủ chưa xác nhận khôi phục tài khoản.");
      }

      setConfirmedMoves((moves) => ({ ...moves, [u._id]: { ...u, ...data.user } }));
      showToast("success", data.message || `Đã khôi phục tài khoản [${u.name}]!`);
      startTransition(() => {
        router.refresh();
      });
    } catch (err: unknown) {
      showToast("error", err instanceof Error ? err.message : "Khôi phục thất bại");
    } finally {
      setRestoringId(null);
    }
  };

  // Xử lý tạo mới tài khoản (POST)
  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError("");
    setCreateLoading(true);

    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(createForm),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || "Không thể tạo tài khoản");
      }

      showToast("success", `Tạo tài khoản [${data.user.name}] thành công!`);
      setIsCreateOpen(false);
      setCreateForm({
        name: "",
        email: "",
        phone_number: "",
        password: "",
        role: "student",
        status: "active",
      });

      startTransition(() => {
        router.refresh();
      });
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : "Đã có lỗi xảy ra");
    } finally {
      setCreateLoading(false);
    }
  };

  // Mở modal sửa
  const openEditModal = (u: ManagedUser) => {
    setEditingUser(u);
    setEditForm({
      name: u.name,
      phone_number: u.phone_number || "",
      password: "",
      role: u.role,
      status: u.status,
    });
    setEditError("");
  };

  // Xử lý cập nhật thông tin & phân quyền (PATCH)
  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditError("");
    setEditLoading(true);

    try {
      const payload: Record<string, unknown> = {
        name: editForm.name,
        phone_number: editForm.phone_number,
        role: editForm.role,
        status: editForm.status,
      };

      if (editForm.password && editForm.password.trim().length > 0) {
        payload.password = editForm.password;
      }

      const res = await fetch(`/api/admin/users/${editingUser._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || "Không thể cập nhật tài khoản");
      }

      showToast("success", `Đã cập nhật thông tin cho [${data.user.name}]!`);
      setEditingUser(null);

      startTransition(() => {
        router.refresh();
      });
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : "Đã có lỗi xảy ra");
    } finally {
      setEditLoading(false);
    }
  };

  // Xử lý nhanh Khóa / Mở khóa tài khoản (PATCH status)
  const handleToggleStatus = async (u: ManagedUser) => {
    if (u._id === currentAdminId && u.status === "active") {
      showToast("error", "Ràng buộc an ninh: Bạn không thể tự khóa tài khoản của chính mình!");
      return;
    }

    const nextStatus = u.status === "active" ? "disabled" : "active";
    const actionLabel = nextStatus === "active" ? "Mở khóa" : "Khóa";

    try {
      const res = await fetch(`/api/admin/users/${u._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Không thể ${actionLabel} tài khoản`);
      }

      showToast("success", `Đã ${actionLabel.toLowerCase()} tài khoản [${u.name}] thành công!`);

      startTransition(() => {
        router.refresh();
      });
    } catch (err: unknown) {
      showToast("error", err instanceof Error ? err.message : "Thao tác thất bại");
    }
  };

  // Xử lý Chuyển tài khoản vào thùng rác (DELETE soft delete)
  const handleDeleteConfirm = async () => {
    if (!deletingUser) return;

    if (deletingUser._id === currentAdminId) {
      showToast("error", "Ràng buộc an ninh: Bạn không thể tự chuyển tài khoản của chính mình vào thùng rác!");
      setDeletingUser(null);
      return;
    }

    setDeleteLoading(true);
    setDeleteError("");

    try {
      const res = await fetch(`/api/admin/users/${deletingUser._id}`, {
        method: "DELETE",
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Không thể chuyển tài khoản vào thùng rác");
      }
      if (data.user?._id !== deletingUser._id || data.user.is_deleted !== true) {
        throw new Error("Máy chủ chưa xác nhận chuyển tài khoản vào thùng rác.");
      }

      setConfirmedMoves((moves) => ({
        ...moves,
        [deletingUser._id]: { ...deletingUser, ...data.user },
      }));
      setTrashSearchQuery("");
      setActiveTab("trash");
      showToast("success", data.message || `Đã chuyển tài khoản [${deletingUser.name}] vào thùng rác!`);
      setDeletingUser(null);

      startTransition(() => {
        router.refresh();
      });
    } catch (err: unknown) {
      setDeleteError(err instanceof Error ? err.message : "Lỗi khi chuyển vào thùng rác");
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <div>
      {/* Toast Alert */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-2xl shadow-xl text-xs font-bold text-white transition-all transform animate-bounce">
          <div
            className={`flex items-center gap-2 px-4 py-3 rounded-xl shadow-lg ${toast.type === "success"
              ? "bg-emerald-600 border border-emerald-400"
              : "bg-rose-600 border border-rose-400"
              }`}
          >
            <span>{toast.type === "success" ? "✓" : "⚠"}</span>
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="mb-6 flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab("users")}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
            activeTab === "users"
              ? "bg-indigo-600 text-white shadow-xs"
              : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50"
          }`}
        >
          <span>Danh sách tài khoản</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] ${
              activeTab === "users"
                ? "bg-white/20 text-white"
                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
            }`}
          >
            {stats.total}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("trash")}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
            activeTab === "trash"
              ? "bg-rose-600 text-white shadow-xs"
              : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50"
          }`}
        >
          <span>Thùng rác</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] ${
              activeTab === "trash"
                ? "bg-white/20 text-white"
                : "bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300"
            }`}
          >
            {trashUsers.length}
          </span>
        </button>
      </div>

      {activeTab === "trash" && (
        <div className="space-y-4">
          <div className="bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200/80 dark:border-rose-900/60 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-rose-800 dark:text-rose-300">
                Thùng rác tài khoản ({trashUsers.length})
              </h3>
              <p className="text-xs text-rose-700/80 dark:text-rose-300/80 mt-0.5">
                Tài khoản trong thùng rác bị khóa toàn bộ quyền đăng nhập và phiên đang hoạt động, nhưng vẫn giữ nguyên ID để truy xuất tác giả câu hỏi và lịch sử bài thi.
              </p>
            </div>
            <input
              type="text"
              value={trashSearchQuery}
              onChange={(e) => setTrashSearchQuery(e.target.value)}
              placeholder="Tìm trong thùng rác..."
              className="px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none sm:w-64"
            />
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-xs font-semibold border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Tài Khoản / Họ Tên</th>
                    <th className="py-3 px-4">Vai Trò</th>
                    <th className="py-3 px-4">Trạng Thái</th>
                    <th className="py-3 px-4">Ngày Vào Thùng Rác</th>
                    <th className="py-3 px-4 text-right">Khôi Phục / Kiểm Tra</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredTrashUsers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-slate-400">
                        {trashSearchQuery.trim()
                          ? "Không tìm thấy tài khoản phù hợp trong thùng rác."
                          : "Thùng rác hiện đang trống."}
                      </td>
                    </tr>
                  ) : (
                    filteredTrashUsers.map((u) => {
                      const roleLabels = {
                        admin: "Admin",
                        instructor: "Giảng viên",
                        student: "Học viên",
                      };
                      const isBusy = restoringId === u._id;

                      return (
                        <tr key={u._id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                          <td className="py-3.5 px-4">
                            <Link
                              href={getAdminUserProfileHref(u._id)}
                              className="font-semibold text-sm text-indigo-600 hover:underline dark:text-indigo-400 block"
                            >
                              {u.name}
                            </Link>
                            <div className="text-[11px] text-slate-500">{u.email}</div>
                            <div className="text-[10px] text-slate-400">ID: {u._id}</div>
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span className="px-2.5 py-0.5 rounded-full border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 font-semibold">
                              {roleLabels[u.role]}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-semibold">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                              Trong thùng rác • Đã khóa
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap">
                            {u.deleted_at
                              ? new Date(u.deleted_at).toLocaleString("vi-VN")
                              : "—"}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <Link
                                href={getAdminUserProfileHref(u._id)}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold"
                              >
                                Xem hồ sơ
                              </Link>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRestoreUser(u, true)}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                              >
                                {isBusy ? "Đang xử lý..." : "Khôi phục & Mở khóa"}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRestoreUser(u, false)}
                                className="px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300 text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                              >
                                Khôi phục (Giữ khóa)
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === "users" && (
        <>

      {/* 3 Metric Filter Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <button
          onClick={() => setRoleFilter(roleFilter === "student" ? "all" : "student")}
          className={`p-4 rounded-2xl border text-left transition-all duration-150 shadow-xs hover:shadow-md cursor-pointer ${roleFilter === "student"
            ? "bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-500 ring-2 ring-emerald-500/20"
            : "bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800/80 hover:border-slate-300"
            }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              HỌC VIÊN
            </span>
            <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
            </div>
          </div>
          <div className="text-3xl font-bold text-slate-900 dark:text-white tracking-tight">{stats.student}</div>
          <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium mt-1.5 flex items-center gap-1">
            <span>●</span>
            <span>{roleFilter === "student" ? "Đang lọc • Bấm để hủy" : "Bấm để lọc theo học viên"}</span>
          </div>
        </button>

        <button
          onClick={() => setRoleFilter(roleFilter === "instructor" ? "all" : "instructor")}
          className={`p-4 rounded-2xl border text-left transition-all duration-150 shadow-xs hover:shadow-md cursor-pointer ${roleFilter === "instructor"
            ? "bg-blue-50/80 dark:bg-blue-950/40 border-blue-500 ring-2 ring-blue-500/20"
            : "bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800/80 hover:border-slate-300"
            }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              GIẢNG VIÊN
            </span>
            <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 flex items-center justify-center">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
              </svg>
            </div>
          </div>
          <div className="text-3xl font-bold text-slate-900 dark:text-white tracking-tight">{stats.instructor}</div>
          <div className="text-xs text-blue-600 dark:text-blue-400 font-medium mt-1.5 flex items-center gap-1">
            <span>●</span>
            <span>{roleFilter === "instructor" ? "Đang lọc • Bấm để hủy" : "Bấm để lọc theo giảng viên"}</span>
          </div>
        </button>

        <button
          onClick={() => setRoleFilter(roleFilter === "admin" ? "all" : "admin")}
          className={`p-4 rounded-2xl border text-left transition-all duration-150 shadow-xs hover:shadow-md cursor-pointer ${roleFilter === "admin"
            ? "bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-500 ring-2 ring-indigo-500/20"
            : "bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800/80 hover:border-slate-300"
            }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">QUẢN TRỊ VIÊN</span>
            <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 flex items-center justify-center">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
            </div>
          </div>
          <div className="text-3xl font-bold text-slate-900 dark:text-white tracking-tight">{stats.admin}</div>
          <div className="text-xs text-indigo-600 dark:text-indigo-400 font-medium mt-1.5 flex items-center gap-1">
            <span>●</span>
            <span>{roleFilter === "admin" ? "Đang lọc • Bấm để hủy" : "Bấm để lọc theo quản trị"}</span>
          </div>
        </button>
      </div>

      {/* Action Toolbar: Search, Filters, Add Button */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-4 sm:p-5 shadow-xs mb-6 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        {/* Search Input */}
        <div className="relative flex-1">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 pointer-events-none text-slate-400">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo họ tên, email hoặc số điện thoại..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600 text-xs font-medium"
            >
              ✕
            </button>
          )}
        </div>

        {/* Status Filter Dropdown & Add Button */}
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 text-sm font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="all">Tất cả trạng thái ({stats.total})</option>
            <option value="active">● Đang hoạt động ({stats.active})</option>
            <option value="disabled">● Đã bị khóa ({stats.disabled})</option>
          </select>

          <button
            onClick={() => {
              setIsCreateOpen(true);
              setCreateError("");
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 active:scale-95 transition shadow-sm shadow-indigo-600/20 shrink-0 cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4" />
            </svg>
            <span>Thêm Tài Khoản Mới</span>
          </button>
        </div>
      </div>

      {/* Users Data Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
          <div>
            Hiển thị <strong>{filteredUsers.length}</strong> / <strong>{stats.total}</strong> tài khoản
            {isPending && <span className="ml-2 text-indigo-500 animate-pulse font-medium">Đang đồng bộ...</span>}
          </div>
          {(searchQuery || roleFilter !== "all" || statusFilter !== "all") && (
            <button
              onClick={() => {
                setSearchQuery("");
                setRoleFilter("all");
                setStatusFilter("all");
              }}
              className="text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-xs font-semibold border-y border-slate-100 dark:border-slate-800">
              <tr>
                <th className="py-3 px-4 whitespace-nowrap">Tài Khoản / Họ Tên</th>
                <th className="py-3 px-4 whitespace-nowrap">Liên Hệ</th>
                <th className="py-3 px-4 whitespace-nowrap">Vai Trò</th>
                <th className="py-3 px-4 whitespace-nowrap">Trạng Thái</th>
                <th className="py-3 px-4 whitespace-nowrap">Ngày Tạo</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Thao Tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400 text-xs">
                    Không tìm thấy tài khoản nào phù hợp với bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u, index) => {
                  const isCurrentAdmin = u._id === currentAdminId;

                  const roleBadgeStyles = {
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

                  return (
                    <tr
                      key={u._id}
                      className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition ${u.status === "disabled" ? "opacity-60 bg-slate-50/40 dark:bg-slate-900/40" : ""
                        }`}
                    >
                      {/* Name & Avatar */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3 min-w-[220px]">
                          <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center font-bold text-white text-xs shrink-0 shadow-xs">
                            {u.name?.charAt(0).toUpperCase() || "U"}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-white">
                              <Link
                                href={getAdminUserProfileHref(u._id)}
                                className="hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline transition"
                              >
                                {u.name}
                              </Link>
                              {isCurrentAdmin && (
                                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 whitespace-nowrap shrink-0">
                                  Bạn
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400 font-normal tracking-wide" title={`ID: ${u._id}`}>Mã: #{u._id.slice(-6)}</div>
                            {u.role === "instructor" && u.specializations && u.specializations.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {u.specializations.slice(0, 2).map((specName) => (
                                  <span
                                    key={specName}
                                    className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300 text-[10px] font-medium"
                                  >
                                    {specName}
                                  </span>
                                ))}
                                {u.specializations.length > 2 && (
                                  <span className="text-[10px] text-slate-400">
                                    +{u.specializations.length - 2}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Contact */}
                      <td className="py-3.5 px-4">
                        <div className="text-sm text-slate-700 dark:text-slate-300 font-normal">{u.email}</div>
                        {u.phone_number ? (
                          <div className="text-xs text-slate-500 font-normal">{u.phone_number}</div>
                        ) : (
                          <span className="text-xs text-slate-400 font-normal">Chưa cập nhật SĐT</span>
                        )}
                      </td>

                      {/* Role */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-xs font-semibold whitespace-nowrap ${roleBadgeStyles[u.role] || roleBadgeStyles.student
                            }`}
                        >
                          {roleLabels[u.role] || u.role}
                        </span>
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {u.status === "active" ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium text-xs whitespace-nowrap">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            Hoạt động
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-medium text-xs whitespace-nowrap">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                            Đã bị khóa
                          </span>
                        )}
                      </td>

                      {/* Created date */}
                      <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400 text-xs font-medium whitespace-nowrap">{createdDate}</td>

                      {/* Actions: Menu 3 chấm Dropdown (Phương án 3) */}
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="relative inline-block text-left">
                          <button
                            type="button"
                            onClick={() => setOpenMenuId(openMenuId === u._id ? null : u._id)}
                            className={`p-2 rounded-xl border transition-all duration-150 cursor-pointer ${
                              openMenuId === u._id
                                ? "bg-indigo-50 border-indigo-300 text-indigo-600 dark:bg-indigo-950/60 dark:border-indigo-700 dark:text-indigo-300 ring-2 ring-indigo-500/20"
                                : "border-slate-200/80 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                            }`}
                            title="Thao tác"
                            aria-expanded={openMenuId === u._id}
                          >
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z" />
                            </svg>
                          </button>

                          {/* Dropdown Menu */}
                          {openMenuId === u._id && (
                            <>
                              <div
                                className="fixed inset-0 z-20"
                                onClick={() => setOpenMenuId(null)}
                              />
                              <div
                                className={`absolute right-0 w-52 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-xl p-1.5 z-30 animate-fade-in ${
                                  index >= filteredUsers.length - 2 && filteredUsers.length > 2
                                    ? "bottom-full mb-2"
                                    : "top-full mt-2"
                                }`}
                              >
                                {isCurrentAdmin ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        router.push(getAdminUserProfileHref(u._id));
                                      }}
                                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition cursor-pointer text-left"
                                    >
                                      <svg className="w-3.5 h-3.5 text-indigo-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                                      </svg>
                                      <span>Xem hồ sơ &amp; Kiểm tra</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        openEditModal(u);
                                      }}
                                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer text-left"
                                    >
                                      <svg className="w-3.5 h-3.5 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                      </svg>
                                      <span>Chỉnh sửa thông tin</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        router.push("/admin/profile");
                                      }}
                                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer text-left"
                                    >
                                      <svg className="w-3.5 h-3.5 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                                      </svg>
                                      <span>Xem hồ sơ cá nhân</span>
                                    </button>

                                    <div className="mt-1 pt-1.5 border-t border-slate-100 dark:border-slate-800 px-3 py-1 flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                      <span>Tài khoản được bảo vệ</span>
                                    </div>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        router.push(getAdminUserProfileHref(u._id));
                                      }}
                                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition cursor-pointer text-left"
                                    >
                                      <svg className="w-3.5 h-3.5 text-indigo-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                                      </svg>
                                      <span>Xem hồ sơ &amp; Kiểm tra</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        openEditModal(u);
                                      }}
                                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer text-left"
                                    >
                                      <svg className="w-3.5 h-3.5 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                      </svg>
                                      <span>Chỉnh sửa &amp; Phân quyền</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        handleToggleStatus(u);
                                      }}
                                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition cursor-pointer text-left ${
                                        u.status === "active"
                                          ? "text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                                          : "text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                                      }`}
                                    >
                                      {u.status === "active" ? (
                                        <>
                                          <svg className="w-3.5 h-3.5 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                                          </svg>
                                          <span>Khóa tài khoản</span>
                                        </>
                                      ) : (
                                        <>
                                          <svg className="w-3.5 h-3.5 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 11V7a4 4 0 118 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z" />
                                          </svg>
                                          <span>Mở khóa tài khoản</span>
                                        </>
                                      )}
                                    </button>

                                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        setDeleteError("");
                                        setDeletingUser(u);
                                      }}
                                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer text-left"
                                    >
                                      <svg className="w-3.5 h-3.5 text-rose-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                      </svg>
                                      <span>Chuyển vào thùng rác</span>
                                    </button>
                                  </>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}

      {/* ================= MODAL: THÊM TÀI KHOẢN MỚI ================= */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl relative">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Thêm Tài Khoản Mới
              </h3>
              <button
                onClick={() => setIsCreateOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-sm font-semibold"
              >
                ✕
              </button>
            </div>

            <p className="text-sm text-slate-500 mb-6 leading-relaxed">
              Tạo tài khoản và phân quyền trực tiếp cho Giảng viên hoặc Học viên trong hệ thống.
            </p>

            {createError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 text-xs font-semibold">
                ⚠ {createError}
              </div>
            )}

            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Họ Và Tên *
                </label>
                <input
                  type="text"
                  required
                  value={createForm.name}
                  onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                  placeholder="Ví dụ: ThS. Nguyễn Văn A"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Địa Chỉ Email *
                </label>
                <input
                  type="email"
                  required
                  value={createForm.email}
                  onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                  placeholder="name@organization.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Số Điện Thoại
                  </label>
                  <input
                    type="text"
                    value={createForm.phone_number}
                    onChange={(e) => setCreateForm({ ...createForm, phone_number: e.target.value })}
                    placeholder="0905..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Mật Khẩu Khởi Tạo *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={createForm.password}
                    onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                    placeholder="Tối thiểu 6 ký tự"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Phân Quyền (Vai Trò) *
                  </label>
                  <select
                    value={createForm.role}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        role: e.target.value as "admin" | "instructor" | "student",
                      })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  >
                    <option value="student">🎓 Học viên</option>
                    <option value="instructor">👨‍🏫 Giảng viên</option>
                    <option value="admin">👑 Admin</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Trạng Thái Ban Đầu *
                  </label>
                  <select
                    value={createForm.status}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        status: e.target.value as "active" | "disabled",
                      })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  >
                    <option value="active">🟢 Đang hoạt động</option>
                    <option value="disabled">🔴 Khóa tài khoản</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50"
                >
                  Hủy Bỏ
                </button>
                <button
                  type="submit"
                  disabled={createLoading}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition shadow-sm disabled:opacity-50"
                >
                  {createLoading ? "Đang tạo..." : "Xác Nhận Tạo"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: CHỈNH SỬA & PHÂN QUYỀN ================= */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl relative">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Cập Nhật & Phân Quyền
              </h3>
              <button
                onClick={() => setEditingUser(null)}
                className="text-slate-400 hover:text-slate-600 text-sm font-semibold"
              >
                ✕
              </button>
            </div>

            <p className="text-sm text-slate-500 mb-4">
              Tài khoản: <strong className="text-slate-800 dark:text-slate-200">{editingUser.email}</strong>
            </p>

            {editError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 text-xs font-semibold">
                ⚠ {editError}
              </div>
            )}

            <form onSubmit={handleEditSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Họ Và Tên
                </label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Số Điện Thoại
                </label>
                <input
                  type="text"
                  value={editForm.phone_number}
                  onChange={(e) => setEditForm({ ...editForm, phone_number: e.target.value })}
                  placeholder="Chưa cập nhật SĐT"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Vai Trò (Phân Quyền)
                  </label>
                  <select
                    value={editForm.role}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        role: e.target.value as "admin" | "instructor" | "student",
                      })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  >
                    <option value="student">🎓 Học viên</option>
                    <option value="instructor">👨‍🏫 Giảng viên</option>
                    <option value="admin">👑 Admin</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Trạng Thái
                  </label>
                  <select
                    value={editForm.status}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        status: e.target.value as "active" | "disabled",
                      })
                    }
                    disabled={editingUser._id === currentAdminId}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-50"
                  >
                    <option value="active">🟢 Đang hoạt động</option>
                    <option value="disabled">🔴 Đã bị khóa</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Đổi Mật Khẩu Mới (Tùy chọn)
                </label>
                <input
                  type="password"
                  value={editForm.password}
                  onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
                  placeholder="Để trống nếu không muốn đổi mật khẩu"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50"
                >
                  Hủy Bỏ
                </button>
                <button
                  type="submit"
                  disabled={editLoading}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition shadow-sm disabled:opacity-50"
                >
                  {editLoading ? "Đang lưu..." : "Lưu Thay Đổi"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: XÁC NHẬN CHUYỂN VÀO THÙNG RÁC ================= */}
      {deletingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 max-w-sm w-full shadow-2xl text-center">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 mx-auto flex items-center justify-center mb-4">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>

            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-2">
              Chuyển Tài Khoản Vào Thùng Rác?
            </h3>

            <p className="text-sm text-slate-500 mb-6 leading-relaxed">
              Tài khoản của{" "}
              <strong className="text-slate-800 dark:text-slate-200 font-semibold">{deletingUser.name}</strong> (
              <span>{deletingUser.email}</span>) sẽ bị chuyển vào thùng rác và khóa quyền truy cập ngay lập tức. ID và dữ liệu câu hỏi, lịch sử bài thi vẫn được giữ nguyên và có thể khôi phục lại.
            </p>

            {deleteError && (
              <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
                {deleteError}
              </p>
            )}

            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setDeletingUser(null)}
                disabled={deleteLoading}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirm}
                disabled={deleteLoading}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-medium transition shadow-sm disabled:opacity-50 cursor-pointer"
              >
                {deleteLoading ? "Đang xử lý..." : "Chuyển vào thùng rác"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
