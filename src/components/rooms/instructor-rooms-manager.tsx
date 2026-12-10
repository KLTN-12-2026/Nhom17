"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface ExamOption {
  _id: string;
  title: string;
  duration_minutes: number;
  total_questions: number;
  max_score: number;
  is_published: boolean;
  subject_id?: {
    _id: string;
    subject_name: string;
    is_locked?: boolean;
  } | null;
}

interface StudentOption {
  _id: string;
  name: string;
  email: string;
}

interface RoadmapContentRef {
  content_type?: string;
  exam_id?: string | null;
}

interface RoadmapStageRef {
  contents?: RoadmapContentRef[];
}

interface RoadmapOption {
  _id: string;
  title: string;
  subject_id?: string;
  is_published?: boolean;
  stages?: RoadmapStageRef[];
  contents?: RoadmapContentRef[];
}

interface RoomItem {
  _id: string;
  room_code: string;
  status: "waiting" | "in_progress" | "finished" | "cancelled";
  start_time: string;
  end_time: string;
  candidates_count: number;
  roadmap_id?: string | null;
  roadmap_title?: string;
  invited_count?: number;
  invited_students?: string[];
  require_camera?: boolean;
  submitted_count: number;
  camera_required?: boolean;
  demo_mode?: boolean;
  createdAt: string;
  exam_id?: {
    _id: string;
    title: string;
    duration_minutes: number;
    total_questions: number;
    max_score: number;
    subject_id?: {
      subject_name: string;
      is_locked?: boolean;
    } | null;
  } | null;
}

function formatVnDateTime(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function toLocalInputValue(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

interface InstructorRoomsManagerProps {
  initialExamId?: string;
  initialRoadmapId?: string;
}

export default function InstructorRoomsManager({
  initialExamId = "",
  initialRoadmapId = "",
}: InstructorRoomsManagerProps) {
  const router = useRouter();
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [publishedExams, setPublishedExams] = useState<ExamOption[]>([]);
  const [roadmaps, setRoadmaps] = useState<RoadmapOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<
    "all" | "waiting" | "in_progress" | "finished" | "cancelled"
  >("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [rescheduleRoom, setRescheduleRoom] = useState<RoomItem | null>(null);
  const [rescheduleStart, setRescheduleStart] = useState("");
  const [rescheduleEnd, setRescheduleEnd] = useState("");
  const [rescheduling, setRescheduling] = useState(false);
  const [rescheduleError, setRescheduleError] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [roomToDelete, setRoomToDelete] = useState<RoomItem | null>(null);

  // Modal tạo phòng thi
  const [isModalOpen, setIsModalOpen] = useState(
    Boolean(initialExamId || initialRoadmapId)
  );
  const [selectedExamId, setSelectedExamId] = useState(initialExamId);
  const [selectedRoadmapId, setSelectedRoadmapId] = useState<string>(initialRoadmapId);
  const [customRoomCode, setCustomRoomCode] = useState("");
  const [customDuration, setCustomDuration] = useState<string>("");
  const [startTimeInput, setStartTimeInput] = useState<string>(() => {
    const d = new Date(Date.now() + 5 * 60 * 1000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [endTimeInput, setEndTimeInput] = useState<string>(() => {
    const d = new Date(Date.now() + 65 * 60 * 1000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [studentSearch, setStudentSearch] = useState("");
  const [inviteModalRoom, setInviteModalRoom] = useState<RoomItem | null>(null);
  const [inviteRoadmapId, setInviteRoadmapId] = useState<string>("");
  const [inviteSelectedIds, setInviteSelectedIds] = useState<string[]>([]);
  const [inviteSearch, setInviteSearch] = useState("");
  const [savingInvite, setSavingInvite] = useState(false);
  const [inviteError, setInviteError] = useState("");

  const loadData = useCallback(async () => {
    try {
      const [roomsRes, examsRes, studentsRes, roadmapsRes] = await Promise.all([
        fetch("/api/instructor/rooms"),
        fetch("/api/instructor/exams?status=published"),
        fetch("/api/instructor/students"),
        fetch("/api/instructor/roadmaps"),
      ]);
      const roomsData = await roomsRes.json();
      const examsData = await examsRes.json();
      const studentsData = await studentsRes.json();
      const roadmapsData = await roadmapsRes.json();

      if (roomsData.success) {
        setRooms(roomsData.rooms || []);
      }
      if (studentsData.success && Array.isArray(studentsData.students)) {
        setStudents(studentsData.students);
      }
      if (roadmapsData.success && Array.isArray(roadmapsData.roadmaps)) {
        setRoadmaps(roadmapsData.roadmaps);
      }
      if (examsData.success && Array.isArray(examsData.exams)) {
        const writableExams = (examsData.exams as ExamOption[]).filter(
          (e) => !e.subject_id?.is_locked,
        );
        setPublishedExams(writableExams);
        if (initialExamId) {
          const matched = writableExams.find(
            (e: ExamOption) => e._id === initialExamId
          );
          if (matched) {
            setSelectedExamId(matched._id);
            setCustomDuration(String(matched.duration_minutes));
          }
        } else if (writableExams.length > 0) {
          setSelectedExamId((prev) => prev || writableExams[0]._id);
          setCustomDuration(
            (prev) => prev || String(writableExams[0].duration_minutes)
          );
        }
      }
    } catch {
      setErrorMsg("Không thể tải dữ liệu phòng thi. Vui lòng thử lại.");
    } finally {
      setLoading(false);
    }
  }, [initialExamId]);

  useEffect(() => {
    let ignore = false;
    Promise.all([
      fetch("/api/instructor/rooms").then((res) => res.json()),
      fetch("/api/instructor/exams?status=published").then((res) => res.json()),
      fetch("/api/instructor/students").then((res) => res.json()),
      fetch("/api/instructor/roadmaps").then((res) => res.json()),
    ])
      .then(([roomsData, examsData, studentsData, roadmapsData]) => {
        if (ignore) return;
        if (roomsData.success) {
          setRooms(roomsData.rooms || []);
        }
        if (studentsData.success && Array.isArray(studentsData.students)) {
          setStudents(studentsData.students);
        }
        if (roadmapsData.success && Array.isArray(roadmapsData.roadmaps)) {
          setRoadmaps(roadmapsData.roadmaps);
        }
        if (examsData.success && Array.isArray(examsData.exams)) {
          const writableExams = (examsData.exams as ExamOption[]).filter(
            (e) => !e.subject_id?.is_locked,
          );
          setPublishedExams(writableExams);
          if (initialExamId) {
            const matched = writableExams.find(
              (e: ExamOption) => e._id === initialExamId
            );
            if (matched) {
              setSelectedExamId(matched._id);
              setCustomDuration(String(matched.duration_minutes));
            }
          } else if (writableExams.length > 0) {
            setSelectedExamId((prev) => prev || writableExams[0]._id);
            setCustomDuration(
              (prev) => prev || String(writableExams[0].duration_minutes)
            );
          }
        }
      })
      .catch(() => {
        if (!ignore) {
          setErrorMsg("Không thể tải dữ liệu phòng thi. Vui lòng thử lại.");
        }
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });

    return () => {
      ignore = true;
    };
  }, [initialExamId]);

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rooms.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (q) {
        const codeMatch = r.room_code?.toLowerCase().includes(q);
        const titleMatch = r.exam_id?.title?.toLowerCase().includes(q);
        if (!codeMatch && !titleMatch) return false;
      }
      return true;
    });
  }, [rooms, statusFilter, searchQuery]);

  const handleSelectExamChange = (examId: string) => {
    setSelectedExamId(examId);
    const matched = publishedExams.find((e) => e._id === examId);
    if (matched) {
      setCustomDuration(String(matched.duration_minutes));
      const startMs = new Date(startTimeInput).getTime();
      if (!Number.isNaN(startMs)) {
        setEndTimeInput(
          toLocalInputValue(
            new Date(startMs + matched.duration_minutes * 60000).toISOString()
          )
        );
      }
    }
  };

  const handleStartTimeChange = (value: string) => {
    setStartTimeInput(value);
    const matched = publishedExams.find((e) => e._id === selectedExamId);
    const durationMin = matched?.duration_minutes || Number(customDuration) || 45;
    const startMs = new Date(value).getTime();
    if (!Number.isNaN(startMs)) {
      setEndTimeInput(
        toLocalInputValue(new Date(startMs + durationMin * 60000).toISOString())
      );
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError("");
    if (!selectedExamId) {
      setCreateError("Vui lòng chọn một đề thi đã xuất bản.");
      return;
    }

    const trimmedCode = customRoomCode.trim().toUpperCase();
    if (trimmedCode && !/^[A-Z0-9]{6}$/.test(trimmedCode)) {
      setCreateError("Mã phòng phải gồm đúng 6 ký tự chữ cái và số (VD: PQP839).");
      return;
    }

    const matchedExam = publishedExams.find((e) => e._id === selectedExamId);
    const startMs = new Date(startTimeInput).getTime();
    const durationNum = matchedExam?.duration_minutes || (customDuration ? Number(customDuration) : 45);
    const parsedEndMs = new Date(endTimeInput).getTime();
    const endMs = Number.isNaN(parsedEndMs) ? startMs + durationNum * 60000 : parsedEndMs;

    if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
      setCreateError("Vui lòng nhập đầy đủ ngày giờ bắt đầu và kết thúc.");
      return;
    }
    if (endMs <= startMs) {
      setCreateError("Giờ kết thúc phải sau giờ bắt đầu.");
      return;
    }
    if ((endMs - startMs) / 60000 < durationNum) {
      setCreateError(
        `Khoảng thời gian mở phòng phải lớn hơn hoặc bằng thời lượng đề thi (${durationNum} phút).`
      );
      return;
    }

    setCreating(true);
    try {
      const res = await fetch("/api/instructor/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          exam_id: selectedExamId,
          room_code: trimmedCode || undefined,
          duration_minutes: durationNum,
          start_time: new Date(startMs).toISOString(),
          end_time: new Date(endMs).toISOString(),
          roadmap_id: selectedRoadmapId || null,
          invited_students: selectedStudentIds,
          require_camera: true,
          camera_required: true,
          demo_mode: false,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setCreateError(data.message || "Không thể tạo phòng thi.");
        return;
      }

      setIsModalOpen(false);
      setCustomRoomCode("");
      setSelectedRoadmapId("");
      setSelectedStudentIds([]);
      setStudentSearch("");
      if (data.room?._id) {
        router.push(`/instructor/rooms/${data.room._id}`);
      } else {
        await loadData();
      }
    } catch {
      setCreateError("Lỗi kết nối máy chủ khi tạo phòng thi.");
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteRoom = async (room: RoomItem) => {
    setDeletingId(room._id);
    setErrorMsg("");
    try {
      const res = await fetch(`/api/instructor/rooms/${room._id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.message || "Không thể xóa phòng thi.");
        return;
      }
      setRoomToDelete(null);
      await loadData();
    } catch {
      setErrorMsg("Lỗi kết nối khi xóa phòng thi.");
    } finally {
      setDeletingId(null);
    }
  };

  const openRescheduleModal = (room: RoomItem) => {
    setRescheduleRoom(room);
    setRescheduleStart(toLocalInputValue(room.start_time));
    setRescheduleEnd(toLocalInputValue(room.end_time));
    setRescheduleError("");
  };

  const handleRescheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleRoom) return;
    setRescheduleError("");

    const startMs = new Date(rescheduleStart).getTime();
    const durationMin = rescheduleRoom.exam_id?.duration_minutes || 45;
    const parsedEndMs = new Date(rescheduleEnd).getTime();
    const endMs = Number.isNaN(parsedEndMs) ? startMs + durationMin * 60000 : parsedEndMs;

    if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
      setRescheduleError("Vui lòng nhập đầy đủ thời gian bắt đầu và kết thúc mới.");
      return;
    }
    if (endMs <= startMs) {
      setRescheduleError("Giờ kết thúc mới phải sau giờ bắt đầu mới.");
      return;
    }
    if ((endMs - startMs) / 60000 < durationMin) {
      setRescheduleError(
        `Thời gian mở phòng phải lớn hơn hoặc bằng thời lượng đề thi (${durationMin} phút).`
      );
      return;
    }

    setRescheduling(true);
    try {
      const res = await fetch(`/api/instructor/rooms/${rescheduleRoom._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reschedule",
          start_time: new Date(startMs).toISOString(),
          end_time: new Date(endMs).toISOString(),
          require_camera: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setRescheduleError(data.message || "Không thể đổi lịch phòng thi.");
        return;
      }
      setRescheduleRoom(null);
      await loadData();
    } catch {
      setRescheduleError("Lỗi kết nối máy chủ khi đổi lịch.");
    } finally {
      setRescheduling(false);
    }
  };

  const openInviteModal = (room: RoomItem) => {
    setInviteModalRoom(room);
    setInviteRoadmapId(room.roadmap_id || "");
    setInviteSelectedIds(room.invited_students || []);
    setInviteSearch("");
    setInviteError("");
  };

  const handleSaveInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteModalRoom) return;
    setSavingInvite(true);
    setInviteError("");
    try {
      const res = await fetch(`/api/instructor/rooms/${inviteModalRoom._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_invited",
          roadmap_id: inviteRoadmapId || null,
          invited_students: inviteSelectedIds,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setInviteError(data.message || "Không thể cập nhật danh sách dự thi.");
        return;
      }
      setInviteModalRoom(null);
      await loadData();
    } catch {
      setInviteError("Lỗi kết nối máy chủ.");
    } finally {
      setSavingInvite(false);
    }
  };

  const handleCancelRoom = async (room: RoomItem) => {
    setDeletingId(room._id);
    setErrorMsg("");
    try {
      const res = await fetch(`/api/instructor/rooms/${room._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel" }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.message || "Không thể hủy phòng thi.");
        return;
      }
      await loadData();
    } catch {
      setErrorMsg("Lỗi kết nối khi hủy phòng thi.");
    } finally {
      setDeletingId(null);
    }
  };

  const statusBadge = (status: RoomItem["status"]) => {
    if (status === "waiting") {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
          Phòng chờ
        </span>
      );
    }
    if (status === "in_progress") {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
          Đang thi
        </span>
      );
    }
    if (status === "cancelled") {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800">
          <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
          Đã hủy
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700">
        <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
        Đã kết thúc
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Thanh bộ lọc & nút tạo mới */}
      <div className="border border-slate-200/80 dark:border-slate-800 p-3 rounded-xl bg-white dark:bg-slate-900 flex flex-col md:flex-row items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          {/* Search */}
          <div className="relative min-w-[220px] flex-1 sm:flex-initial">
            <span className="absolute inset-y-0 left-3 flex items-center text-slate-400 pointer-events-none">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm mã phòng hoặc tên đề thi..."
              className="w-full text-xs pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
            />
          </div>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(
                e.target.value as
                  | "all"
                  | "waiting"
                  | "in_progress"
                  | "finished"
                  | "cancelled"
              )
            }
            className="text-xs py-1.5 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium focus:outline-none"
          >
            <option value="all">Mọi trạng thái</option>
            <option value="waiting">Phòng chờ</option>
            <option value="in_progress">Đang thi</option>
            <option value="finished">Đã kết thúc</option>
            <option value="cancelled">Đã hủy</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            setCreateError("");
            setIsModalOpen(true);
          }}
          className="w-full md:w-auto px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 font-medium text-xs transition flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4" />
          </svg>
          <span>Tạo phòng thi mới</span>
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-800 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* Danh sách phòng thi */}
      {loading ? (
        <div className="py-16 text-center border border-slate-200/80 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
          <div className="inline-block w-7 h-7 border-2 border-slate-900 dark:border-white border-t-transparent rounded-full animate-spin mb-2" />
          <p className="text-xs text-slate-500">Đang tải danh sách phòng thi...</p>
        </div>
      ) : filteredRooms.length === 0 ? (
        <div className="py-16 text-center border border-dashed border-slate-300 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 px-4">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1">
            Chưa có phòng thi nào trong mục này
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4 max-w-md mx-auto">
            Tạo phòng thi từ đề thi đã xuất bản để cấp mã PIN cho học viên tham gia phòng chờ và làm bài đồng bộ.
          </p>
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 transition cursor-pointer"
          >
            <span>+ Tạo phòng thi mới</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredRooms.map((room) => {
            const exam = room.exam_id;
            const durationMin = Math.max(
              1,
              Math.round(
                (new Date(room.end_time).getTime() -
                  new Date(room.start_time).getTime()) /
                  60000
              )
            );

            return (
              <div
                key={room._id}
                className="border border-slate-200/80 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 p-4 shadow-2xs hover:shadow-sm hover:border-slate-300 dark:hover:border-slate-700 transition flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className="text-[15px] font-bold text-slate-900 dark:text-white whitespace-nowrap truncate min-w-0">
                      Phòng {room.room_code}
                    </h3>

                    <div className="flex items-center gap-1 shrink-0">
                      {statusBadge(room.status)}
                      {room.status !== "in_progress" && (
                        <button
                          type="button"
                          disabled={deletingId === room._id}
                          onClick={() => setRoomToDelete(room)}
                          title="Xóa phòng thi"
                          className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer disabled:opacity-50"
                        >
                          <svg
                            className="w-3.5 h-3.5"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth="1.75"
                              d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                            />
                          </svg>
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 line-clamp-1 mb-1">
                    Đề thi: {exam?.title || "Đề thi đã bị xóa"}
                  </p>
                  {room.roadmap_title && (
                    <p className="mb-1.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 line-clamp-1">
                      Lộ trình: {room.roadmap_title}
                    </p>
                  )}
                  <p className="mb-3 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    Camera {room.camera_required === false ? "không bắt buộc" : "bắt buộc"}
                  </p>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2.5 flex items-center flex-wrap gap-1.5">
                    <span>
                      {exam?.total_questions || 0} câu •{" "}
                      {room.status === "waiting"
                        ? `${durationMin} phút`
                        : `${exam?.duration_minutes || durationMin} phút`}
                    </span>
                    {exam?.subject_id?.is_locked && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60 text-[10px] font-semibold">
                        Môn đã khóa
                      </span>
                    )}
                  </p>

                  <div className="mb-3 rounded-lg bg-slate-50/70 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Bắt đầu</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {formatVnDateTime(room.start_time)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Kết thúc</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {formatVnDateTime(room.end_time)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 divide-x divide-slate-200/70 dark:divide-slate-700/70 py-2 rounded-lg bg-slate-50/80 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 text-center text-xs">
                    <div className="px-2">
                      <span className="block text-[10px] text-slate-400 font-medium">
                        Đã vào
                      </span>
                      <strong className="text-slate-900 dark:text-white font-semibold">
                        {room.candidates_count}
                        {room.invited_count ? ` / ${room.invited_count}` : ""}
                      </strong>
                    </div>
                    <div className="px-2">
                      <span className="block text-[10px] text-slate-400 font-medium">
                        Đã nộp
                      </span>
                      <strong className="text-slate-900 dark:text-white font-semibold">
                        {room.submitted_count}
                      </strong>
                    </div>
                  </div>
                </div>

                {room.status !== "cancelled" && (
                  <div className="mt-3.5 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
                    <Link
                      href={`/instructor/rooms/${room._id}`}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 text-white text-xs font-medium transition whitespace-nowrap"
                    >
                      <span>
                        {room.status === "finished" ? "Xem kết quả" : "Chi tiết"}
                      </span>
                      <span>→</span>
                    </Link>

                    {(room.status === "waiting" || room.status === "in_progress") && (
                      <button
                        type="button"
                        onClick={() => openInviteModal(room)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap"
                      >
                        Mời HV{room.invited_count ? ` (${room.invited_count})` : ""}
                      </button>
                    )}

                    {room.status === "waiting" && (
                      <>
                        <button
                          type="button"
                          onClick={() => openRescheduleModal(room)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap"
                        >
                          Đổi lịch
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === room._id}
                          onClick={() => handleCancelRoom(room)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                        >
                          Hủy
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal tạo phòng thi mới */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Tạo phòng thi mới
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateRoom} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              {publishedExams.length === 0 ? (
                <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-xs text-amber-800 dark:text-amber-300 space-y-2">
                  <p className="font-semibold">
                    Chưa có đề thi nào ở trạng thái &ldquo;Đã xuất bản&rdquo;.
                  </p>
                  <p>
                    Vui lòng vào mục Quản lý đề thi và bật xuất bản ít nhất 1 đề thi thuộc chuyên môn đã được phê duyệt trước khi mở phòng.
                  </p>
                  <Link
                    href="/instructor/exams"
                    className="inline-block font-bold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Đi tới Quản lý đề thi →
                  </Link>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                      Chọn đề thi
                    </label>
                    <select
                      value={selectedExamId}
                      onChange={(e) => handleSelectExamChange(e.target.value)}
                      required
                      className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
                    >
                      {publishedExams.map((exam) => (
                        <option key={exam._id} value={exam._id}>
                          {exam.title} ({exam.total_questions} câu •{" "}
                          {exam.duration_minutes} phút)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                      Mã phòng (Tuỳ chọn)
                    </label>
                    <input
                      type="text"
                      value={customRoomCode}
                      onChange={(e) =>
                        setCustomRoomCode(
                          e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase()
                        )
                      }
                      placeholder="Để trống để tự sinh (6 ký tự chữ & số)"
                      maxLength={6}
                      className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-xs sm:text-sm font-mono font-bold uppercase text-slate-900 dark:text-white outline-none focus:border-blue-500 placeholder:font-sans placeholder:font-normal placeholder:normal-case"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                        Ngày bắt đầu
                      </label>
                      <input
                        type="date"
                        value={startTimeInput.slice(0, 10)}
                        onChange={(e) => {
                          const datePart = e.target.value;
                          const timePart = startTimeInput.slice(11, 16) || "08:00";
                          if (datePart) {
                            handleStartTimeChange(`${datePart}T${timePart}`);
                          }
                        }}
                        required
                        className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                        Giờ bắt đầu (Giờ VN)
                      </label>
                      <input
                        type="time"
                        value={startTimeInput.slice(11, 16)}
                        onChange={(e) => {
                          const timePart = e.target.value;
                          const datePart =
                            startTimeInput.slice(0, 10) ||
                            toLocalInputValue().slice(0, 10);
                          if (timePart) {
                            handleStartTimeChange(`${datePart}T${timePart}`);
                          }
                        }}
                        required
                        className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                        Ngày kết thúc
                      </label>
                      <input
                        type="date"
                        value={endTimeInput.slice(0, 10)}
                        onChange={(e) => {
                          const datePart = e.target.value;
                          const timePart = endTimeInput.slice(11, 16) || "09:00";
                          if (datePart) {
                            setEndTimeInput(`${datePart}T${timePart}`);
                          }
                        }}
                        required
                        className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                        Giờ kết thúc (Giờ VN)
                      </label>
                      <input
                        type="time"
                        value={endTimeInput.slice(11, 16)}
                        onChange={(e) => {
                          const timePart = e.target.value;
                          const datePart =
                            endTimeInput.slice(0, 10) ||
                            startTimeInput.slice(0, 10) ||
                            toLocalInputValue().slice(0, 10);
                          if (timePart) {
                            setEndTimeInput(`${datePart}T${timePart}`);
                          }
                        }}
                        required
                        className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                  {endTimeInput && !Number.isNaN(new Date(endTimeInput).getTime()) && (
                    <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">
                        Đóng phòng vào lúc
                      </span>
                      <strong className="text-slate-900 dark:text-white">
                        {formatVnDateTime(new Date(endTimeInput).toISOString())}
                      </strong>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                      Gắn vào Lộ trình luyện thi (Tùy chọn)
                    </label>
                    <select
                      value={selectedRoadmapId}
                      onChange={(e) => setSelectedRoadmapId(e.target.value)}
                      className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
                    >
                      <option value="">Không gắn lộ trình (Phòng thi tự do)</option>
                      {(() => {
                        const activeExam = publishedExams.find((ex) => ex._id === selectedExamId);
                        const activeSubjectId = activeExam?.subject_id?._id || "";
                        const containsSelectedExam = (rm: RoadmapOption) => {
                          if (!selectedExamId) return false;
                          const stageItems = (rm.stages || []).flatMap((s) => s.contents || []);
                          const allItems = [...stageItems, ...(rm.contents || [])];
                          return allItems.some(
                            (item) =>
                              item.content_type === "exam" &&
                              item.exam_id &&
                              String(item.exam_id) === selectedExamId
                          );
                        };
                        const sortedRoadmaps = [...roadmaps].sort((a, b) => {
                          const aScore =
                            (containsSelectedExam(a) ? 2 : 0) +
                            (activeSubjectId && a.subject_id === activeSubjectId ? 1 : 0);
                          const bScore =
                            (containsSelectedExam(b) ? 2 : 0) +
                            (activeSubjectId && b.subject_id === activeSubjectId ? 1 : 0);
                          return bScore - aScore;
                        });
                        return sortedRoadmaps.map((rm) => {
                          const hasExam = containsSelectedExam(rm);
                          const sameSubject =
                            Boolean(activeSubjectId && rm.subject_id === activeSubjectId);
                          return (
                            <option key={rm._id} value={rm._id}>
                              {rm.title}
                              {hasExam ? " (Chứa đề thi)" : sameSubject ? " (Cùng môn)" : ""}
                              {rm.is_published === false ? " (Bản nháp)" : ""}
                            </option>
                          );
                        });
                      })()}
                    </select>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Học viên đã đăng ký lộ trình này sẽ tự động nhận thông báo lịch thi khi đến giờ. Chọn &ldquo;Không gắn lộ trình&rdquo; nếu muốn mở phòng tự do hoặc chỉ mời học viên lẻ.
                    </p>
                  </div>

                  <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                        Mời học viên dự thi (Tùy chọn • {selectedStudentIds.length})
                      </span>
                      {students.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedStudentIds(
                              selectedStudentIds.length === students.length
                                ? []
                                : students.map((s) => s._id)
                            )
                          }
                          className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          {selectedStudentIds.length === students.length
                            ? "Bỏ chọn tất cả"
                            : "Chọn tất cả"}
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      placeholder="Tìm học viên theo tên hoặc email..."
                      className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white outline-none focus:border-blue-500"
                    />
                    <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                      {students.length === 0 ? (
                        <div className="px-3 py-3 text-center text-[11px] text-slate-400">
                          Chưa có học viên nào trong hệ thống.
                        </div>
                      ) : (
                        students
                          .filter((s) => {
                            const q = studentSearch.trim().toLowerCase();
                            if (!q) return true;
                            return (
                              s.name.toLowerCase().includes(q) ||
                              s.email.toLowerCase().includes(q)
                            );
                          })
                          .map((s) => {
                            const checked = selectedStudentIds.includes(s._id);
                            return (
                              <label
                                key={s._id}
                                className="flex items-center gap-2 px-3 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setSelectedStudentIds((prev) =>
                                      checked
                                        ? prev.filter((id) => id !== s._id)
                                        : [...prev, s._id]
                                    )
                                  }
                                  className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600"
                                />
                                <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                                  {s.name}
                                </span>
                                <span className="text-slate-400 truncate ml-auto text-[11px]">
                                  {s.email}
                                </span>
                              </label>
                            );
                          })
                      )}
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Lưu ý: Phòng thi mặc định yêu cầu thí sinh bật camera giám sát. Học viên vào muộn sẽ có thời gian làm bài còn lại ít hơn theo mốc kết thúc chung của phòng.
                  </p>
                </>
              )}

              {createError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-800 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                  {createError}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Hủy
                </button>
                {publishedExams.length > 0 && (
                  <button
                    type="submit"
                    disabled={creating}
                    className="px-5 py-2 rounded-xl bg-slate-900 text-white dark:bg-blue-600 text-xs font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  >
                    {creating ? "Đang khởi tạo..." : "Tạo phòng thi mới"}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal xác nhận xóa phòng thi */}
      {roomToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden p-6 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Xác nhận xóa phòng thi
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Thao tác này sẽ xóa phòng thi khỏi hệ thống
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 text-xs space-y-1.5 mb-4">
              <div className="flex justify-between">
                <span className="text-slate-500">Mã phòng:</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">{roomToDelete.room_code}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Tên đề thi:</span>
                <span className="font-semibold text-slate-900 dark:text-white text-right max-w-[220px] truncate">
                  {roomToDelete.exam_id?.title || "Đề thi"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Trạng thái:</span>
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {roomToDelete.status === "finished" ? "Đã kết thúc" : "Phòng chờ"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Số bài đã nộp:</span>
                <span className="font-bold text-slate-900 dark:text-white">{roomToDelete.submitted_count} bài</span>
              </div>
            </div>

            {roomToDelete.submitted_count > 0 ? (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 text-xs text-rose-700 dark:text-rose-300 leading-relaxed mb-5">
                <div className="font-semibold flex items-center gap-1.5 mb-1">
                  <span>⚠️ Cảnh báo dữ liệu:</span>
                </div>
                Phòng thi này đã có <strong>{roomToDelete.submitted_count} lượt nộp bài</strong> của thí sinh. Khi xóa, toàn bộ kết quả thi, bảng điểm và ảnh chụp bằng chứng giám sát AI của ca thi này sẽ bị xóa vĩnh viễn và không thể khôi phục.
              </div>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-400 mb-5 leading-relaxed">
                Phòng thi chưa có thí sinh nào nộp bài. Bạn có chắc chắn muốn xóa phòng thi này không?
              </p>
            )}

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => setRoomToDelete(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => handleDeleteRoom(roomToDelete)}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
              >
                {deletingId ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Đang xóa...</span>
                  </>
                ) : (
                  <span>Xác nhận xóa</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal đổi lịch phòng thi */}
      {rescheduleRoom && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Đổi lịch phòng {rescheduleRoom.room_code}
              </h3>
              <button
                type="button"
                onClick={() => setRescheduleRoom(null)}
                className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleRescheduleSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                    Ngày bắt đầu mới
                  </label>
                  <input
                    type="date"
                    value={rescheduleStart.slice(0, 10)}
                    onChange={(e) => {
                      const datePart = e.target.value;
                      const timePart = rescheduleStart.slice(11, 16) || "08:00";
                      if (datePart) {
                        const nextStart = `${datePart}T${timePart}`;
                        setRescheduleStart(nextStart);
                        const durationMin = rescheduleRoom.exam_id?.duration_minutes || 45;
                        const sMs = new Date(nextStart).getTime();
                        if (!Number.isNaN(sMs)) {
                          setRescheduleEnd(toLocalInputValue(new Date(sMs + durationMin * 60000).toISOString()));
                        }
                      }
                    }}
                    required
                    className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                    Giờ bắt đầu mới (VN)
                  </label>
                  <input
                    type="time"
                    value={rescheduleStart.slice(11, 16)}
                    onChange={(e) => {
                      const timePart = e.target.value;
                      const datePart =
                        rescheduleStart.slice(0, 10) ||
                        toLocalInputValue().slice(0, 10);
                      if (timePart) {
                        const nextStart = `${datePart}T${timePart}`;
                        setRescheduleStart(nextStart);
                        const durationMin = rescheduleRoom.exam_id?.duration_minutes || 45;
                        const sMs = new Date(nextStart).getTime();
                        if (!Number.isNaN(sMs)) {
                          setRescheduleEnd(toLocalInputValue(new Date(sMs + durationMin * 60000).toISOString()));
                        }
                      }
                    }}
                    required
                    className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                    Ngày kết thúc mới
                  </label>
                  <input
                    type="date"
                    value={rescheduleEnd.slice(0, 10)}
                    onChange={(e) => {
                      const datePart = e.target.value;
                      const timePart = rescheduleEnd.slice(11, 16) || "09:00";
                      if (datePart) setRescheduleEnd(`${datePart}T${timePart}`);
                    }}
                    required
                    className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                    Giờ kết thúc mới (VN)
                  </label>
                  <input
                    type="time"
                    value={rescheduleEnd.slice(11, 16)}
                    onChange={(e) => {
                      const timePart = e.target.value;
                      const datePart =
                        rescheduleEnd.slice(0, 10) ||
                        rescheduleStart.slice(0, 10) ||
                        toLocalInputValue().slice(0, 10);
                      if (timePart) setRescheduleEnd(`${datePart}T${timePart}`);
                    }}
                    required
                    className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
                  />
                </div>
              </div>
              {rescheduleEnd && !Number.isNaN(new Date(rescheduleEnd).getTime()) && (
                <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    Đóng phòng lúc (giờ VN)
                  </span>
                  <strong className="text-slate-900 dark:text-white">
                    {formatVnDateTime(new Date(rescheduleEnd).toISOString())}
                  </strong>
                </div>
              )}

              {rescheduleError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-800 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                  {rescheduleError}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRescheduleRoom(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={rescheduling}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white dark:bg-blue-600 text-xs font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {rescheduling ? "Đang lưu..." : "Lưu lịch mới"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal mời học viên dự thi */}
      {inviteModalRoom && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Danh sách dự thi • Phòng {inviteModalRoom.room_code}
              </h3>
              <button
                type="button"
                onClick={() => setInviteModalRoom(null)}
                className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveInvite} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                  Gắn vào Lộ trình luyện thi (Tùy chọn)
                </label>
                <select
                  value={inviteRoadmapId}
                  onChange={(e) => setInviteRoadmapId(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white outline-none focus:border-blue-500"
                >
                  <option value="">Không gắn lộ trình</option>
                  {roadmaps.map((rm) => (
                    <option key={rm._id} value={rm._id}>
                      {rm.title}
                      {rm.is_published === false ? " (Bản nháp)" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Đã chọn {inviteSelectedIds.length} học viên
                </span>
                {students.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setInviteSelectedIds(
                        inviteSelectedIds.length === students.length
                          ? []
                          : students.map((s) => s._id)
                      )
                    }
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    {inviteSelectedIds.length === students.length
                      ? "Bỏ chọn tất cả"
                      : "Chọn tất cả"}
                  </button>
                )}
              </div>

              <input
                type="text"
                value={inviteSearch}
                onChange={(e) => setInviteSearch(e.target.value)}
                placeholder="Tìm học viên theo tên hoặc email..."
                className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />

              <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
                {students
                  .filter((s) => {
                    const q = inviteSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      s.name.toLowerCase().includes(q) ||
                      s.email.toLowerCase().includes(q)
                    );
                  })
                  .map((s) => {
                    const checked = inviteSelectedIds.includes(s._id);
                    return (
                      <label
                        key={s._id}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setInviteSelectedIds((prev) =>
                              checked
                                ? prev.filter((id) => id !== s._id)
                                : [...prev, s._id]
                            )
                          }
                          className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600"
                        />
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {s.name}
                        </span>
                        <span className="text-slate-400 truncate ml-auto text-[11px]">
                          {s.email}
                        </span>
                      </label>
                    );
                  })}
              </div>

              {inviteError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-800 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                  {inviteError}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setInviteModalRoom(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={savingInvite}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white dark:bg-blue-600 text-xs font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {savingInvite ? "Đang lưu..." : "Lưu & Gửi thông báo"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
