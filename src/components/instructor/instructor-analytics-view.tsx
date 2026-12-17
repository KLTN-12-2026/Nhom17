"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import * as XLSX from "xlsx";
import ExamAiAnalyticsModal from "@/components/exams/exam-ai-analytics-modal";
import MathText from "@/components/common/math-text";

export interface IQuestionStatItem {
  question_id: string;
  order: number;
  content: string;
  difficulty_level: string;
  total_answered: number;
  correct_count: number;
  wrong_count: number;
  correct_rate: number;
  wrong_rate: number;
}

interface IStudentAttemptDetail {
  attempt_id: string;
  student_name: string;
  student_email: string;
  room_code: string;
  exam_title: string;
  score: number;
  max_score: number;
  total_correct: number;
  total_wrong: number;
  duration_seconds: number;
  status: string;
  submit_time: string;
  violation_count: number;
  items: Array<{
    order: number;
    question_id: string;
    content: string;
    difficulty_level: string;
    explanation: string;
    options: Array<{
      _id: string;
      option_label: string;
      content: string;
      is_correct: boolean;
    }>;
    selected_option_id: string | null;
    is_correct: boolean;
    answered: boolean;
  }>;
}

export interface IExamSubmissionRow {
  attempt_id: string;
  student_name: string;
  student_email: string;
  attempt_status?: string;
  score: number;
  total_correct: number;
  total_wrong: number;
  duration_seconds: number;
  submit_time: string;
}

export interface IRoomAnalyticsItem {
  room_id: string;
  room_code: string;
  room_status: string;
  start_time: string;
  end_time: string;
  exam_id: string;
  exam_title: string;
  total_questions: number;
  max_score: number;
  pass_score: number;
  invited_count: number;
  absent_count: number;
  total_submissions: number;
  average_score: number;
  highest_score: number;
  lowest_score: number;
  pass_rate: number;
  submissions: IExamSubmissionRow[];
  question_stats?: IQuestionStatItem[];
}

function formatVnDate(iso?: string): string {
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

export default function InstructorAnalyticsView({
  rooms,
}: {
  rooms: IRoomAnalyticsItem[];
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedExamFilter, setSelectedExamFilter] = useState("all");
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [openAiModal, setOpenAiModal] = useState(false);
  const [questionSortMode, setQuestionSortMode] = useState<"order" | "hardest">("order");
  const [attemptDetail, setAttemptDetail] = useState<IStudentAttemptDetail | null>(null);
  const [attemptDetailLoading, setAttemptDetailLoading] = useState(false);
  const [attemptDetailError, setAttemptDetailError] = useState("");
  const [attemptModalOpen, setAttemptModalOpen] = useState(false);

  const handleOpenAttemptDetail = async (attemptId: string) => {
    setAttemptModalOpen(true);
    setAttemptDetail(null);
    setAttemptDetailError("");
    setAttemptDetailLoading(true);
    try {
      const res = await fetch(`/api/instructor/analytics/attempt/${attemptId}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.attempt) {
        throw new Error(data.message || "Không thể tải chi tiết bài làm.");
      }
      setAttemptDetail(data.attempt as IStudentAttemptDetail);
    } catch (err) {
      setAttemptDetailError(
        err instanceof Error ? err.message : "Đã xảy ra lỗi khi tải bài làm.",
      );
    } finally {
      setAttemptDetailLoading(false);
    }
  };

  const examOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of rooms) {
      if (r.exam_id && !map.has(r.exam_id)) {
        map.set(r.exam_id, r.exam_title);
      }
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [rooms]);

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rooms.filter((r) => {
      if (selectedExamFilter !== "all" && r.exam_id !== selectedExamFilter) {
        return false;
      }
      if (q) {
        const codeMatch = r.room_code.toLowerCase().includes(q);
        const titleMatch = r.exam_title.toLowerCase().includes(q);
        if (!codeMatch && !titleMatch) return false;
      }
      return true;
    });
  }, [rooms, searchQuery, selectedExamFilter]);

  const selectedRoom = useMemo(
    () => rooms.find((r) => r.room_id === selectedRoomId) || null,
    [rooms, selectedRoomId]
  );

  const distribution = useMemo(() => {
    const bands = [
      { label: "< 4.0 (Yếu)", count: 0, color: "bg-rose-500" },
      { label: "4.0 - 4.9 (Chưa đạt)", count: 0, color: "bg-amber-500" },
      { label: "5.0 - 6.4 (Trung bình)", count: 0, color: "bg-sky-500" },
      { label: "6.5 - 7.9 (Khá)", count: 0, color: "bg-indigo-500" },
      { label: "8.0 - 10 (Giỏi)", count: 0, color: "bg-emerald-500" },
    ];

    if (!selectedRoom || selectedRoom.total_submissions === 0) return bands;

    for (const sub of selectedRoom.submissions) {
      const maxSc = selectedRoom.max_score || 10;
      const norm10 = maxSc > 0 ? (sub.score / maxSc) * 10 : sub.score;
      if (norm10 < 4) bands[0].count += 1;
      else if (norm10 < 5) bands[1].count += 1;
      else if (norm10 < 6.5) bands[2].count += 1;
      else if (norm10 < 8) bands[3].count += 1;
      else bands[4].count += 1;
    }

    return bands;
  }, [selectedRoom]);

  const handleExportExcel = () => {
    if (!selectedRoom || selectedRoom.submissions.length === 0) return;

    const rows = selectedRoom.submissions.map((s, idx) => ({
      STT: idx + 1,
      "Họ và tên": s.student_name,
      Email: s.student_email,
      "Điểm số": s.score,
      "Thang điểm": selectedRoom.max_score,
      "Số câu đúng": s.total_correct,
      "Số câu sai": s.total_wrong,
      "Thời gian (giây)": s.duration_seconds,
      "Thời điểm nộp": formatVnDate(s.submit_time),
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "BangDiem");
    XLSX.writeFile(wb, `PhoDiem_Phong_${selectedRoom.room_code}.xlsx`);
  };

  if (rooms.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          Chưa có phòng thi nào để thống kê
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Hãy tạo phòng thi để xem phổ điểm và bảng điểm thí sinh.
        </p>
        <div className="pt-1">
          <Link
            href="/instructor/rooms"
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-4 py-2 text-xs font-semibold"
          >
            Đi tới Quản lý phòng thi
          </Link>
        </div>
      </div>
    );
  }

  // Lớp 2: Xem chi tiết 1 phòng thi cụ thể
  if (selectedRoom) {
    const maxBandCount = Math.max(1, ...distribution.map((b) => b.count));

    return (
      <div className="space-y-5 pb-10">
        {/* Thanh điều hướng & Thao tác */}
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSelectedRoomId(null)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
            >
              ← Quay lại
            </button>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                Phòng {selectedRoom.room_code} • {selectedRoom.exam_title}
              </h2>
              <p className="text-[11px] text-slate-500">
                Bắt đầu: {formatVnDate(selectedRoom.start_time)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={selectedRoom.total_submissions === 0}
              className="px-3.5 py-2 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 disabled:opacity-40 text-xs font-semibold transition cursor-pointer"
            >
              Xuất Excel bảng điểm
            </button>
            {selectedRoom.exam_id && (
              <button
                type="button"
                onClick={() => setOpenAiModal(true)}
                className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-slate-900 text-white text-xs font-semibold transition cursor-pointer"
              >
                Phân tích AI
              </button>
            )}
          </div>
        </div>

        {/* 4 ô tóm tắt */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Đã chấm
            </span>
            <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
              {selectedRoom.total_submissions}
              {selectedRoom.invited_count > 0 ? (
                <span className="text-xs font-normal text-slate-400">
                  {" "}
                  / {selectedRoom.invited_count}
                </span>
              ) : (
                <span className="text-xs font-normal text-slate-400"> bài</span>
              )}
            </div>
            {selectedRoom.invited_count > 0 && (
              <p className="text-[11px] text-slate-500 mt-0.5">
                Vắng / chưa nộp: {selectedRoom.absent_count}
              </p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Điểm trung bình
            </span>
            <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
              {selectedRoom.average_score}
              <span className="text-xs font-normal text-slate-400">
                {" "}
                / {selectedRoom.max_score}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Ngưỡng đạt: {selectedRoom.pass_score} điểm
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Thấp nhất – Cao nhất
            </span>
            <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
              {selectedRoom.lowest_score} – {selectedRoom.highest_score}đ
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Đề gồm {selectedRoom.total_questions} câu
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Tỷ lệ đạt
            </span>
            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
              {selectedRoom.pass_rate}%
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Đạt từ {selectedRoom.pass_score} điểm
            </p>
          </div>
        </div>

        {/* Phổ điểm & Bảng điểm */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Phân Bố Phổ Điểm (Thang 10)
            </h3>
            <div className="space-y-3">
              {distribution.map((band) => {
                const pct =
                  selectedRoom.total_submissions > 0
                    ? Math.round(
                        (band.count / selectedRoom.total_submissions) * 100
                      )
                    : 0;
                const barWidth = Math.round((band.count / maxBandCount) * 100);
                return (
                  <div key={band.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span className="text-slate-700 dark:text-slate-300">
                        {band.label}
                      </span>
                      <span className="text-slate-500">
                        {band.count} em ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${band.color}`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
              Bảng Điểm Thí Sinh ({selectedRoom.total_submissions})
            </h3>
            {selectedRoom.submissions.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                Chưa có học sinh nào nộp bài trong phòng này.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      <th className="pb-2.5 pr-3">Thí sinh</th>
                      <th className="pb-2.5 pr-3">Đúng / Sai</th>
                      <th className="pb-2.5 pr-3">Điểm</th>
                      <th className="pb-2.5 pr-3 text-right">Nộp lúc</th>
                      <th className="pb-2.5 text-right">Chi tiết</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {selectedRoom.submissions.map((sub) => (
                      <tr key={sub.attempt_id}>
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {sub.student_name}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {sub.student_email}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 font-medium">
                          <span className="text-emerald-600 dark:text-emerald-400">
                            {sub.total_correct} đúng
                          </span>{" "}
                          /{" "}
                          <span className="text-rose-600 dark:text-rose-400">
                            {sub.total_wrong} sai
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 font-bold text-slate-900 dark:text-white">
                          {sub.score} / {selectedRoom.max_score}
                          {sub.attempt_status === "revoked" && (
                            <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400">
                              Đình chỉ
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-right text-slate-500 text-[11px]">
                          {formatVnDate(sub.submit_time)}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => void handleOpenAttemptDetail(sub.attempt_id)}
                            className="px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-[11px] font-semibold transition cursor-pointer"
                          >
                            Xem bài làm
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Thống kê tỷ lệ đúng/sai theo từng câu hỏi (PB13) */}
        {selectedRoom.question_stats && selectedRoom.question_stats.length > 0 && (
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Thống Kê Tỷ Lệ Đúng / Sai Theo Từng Câu Hỏi ({selectedRoom.question_stats.length} câu)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Giúp nhận diện nhanh các câu hỏi nhiều học viên làm sai để củng cố kiến thức
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setQuestionSortMode("order")}
                  className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                    questionSortMode === "order"
                      ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-300"
                  }`}
                >
                  Theo thứ tự đề
                </button>
                <button
                  type="button"
                  onClick={() => setQuestionSortMode("hardest")}
                  className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                    questionSortMode === "hardest"
                      ? "bg-rose-600 text-white shadow-2xs"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-300"
                  }`}
                >
                  Sai nhiều nhất
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <th className="pb-2.5 pr-3 w-16">Câu</th>
                    <th className="pb-2.5 pr-3">Nội dung câu hỏi</th>
                    <th className="pb-2.5 pr-3 w-28">Đúng / Sai</th>
                    <th className="pb-2.5 w-48">Tỷ lệ chính xác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {[...selectedRoom.question_stats]
                    .sort((a, b) =>
                      questionSortMode === "hardest"
                        ? b.wrong_rate - a.wrong_rate || b.wrong_count - a.wrong_count
                        : a.order - b.order,
                    )
                    .map((q) => (
                      <tr key={q.question_id}>
                        <td className="py-3 pr-3 align-top font-bold text-slate-700 dark:text-slate-200">
                          Câu {q.order}
                        </td>
                        <td className="py-3 pr-3 align-top text-slate-800 dark:text-slate-200 max-w-md">
                          <div className="line-clamp-2">
                            <MathText text={q.content} />
                          </div>
                        </td>
                        <td className="py-3 pr-3 align-top font-medium whitespace-nowrap">
                          {q.total_answered > 0 ? (
                            <>
                              <span className="text-emerald-600 dark:text-emerald-400">
                                {q.correct_count} đúng
                              </span>
                              {" / "}
                              <span className="text-rose-600 dark:text-rose-400">
                                {q.wrong_count} sai
                              </span>
                            </>
                          ) : (
                            <span className="text-slate-400">Chưa có lượt làm</span>
                          )}
                        </td>
                        <td className="py-3 align-top">
                          <div className="flex items-center justify-between text-[11px] font-semibold mb-1">
                            <span className="text-emerald-600 dark:text-emerald-400">
                              Đúng {q.correct_rate}%
                            </span>
                            <span className="text-rose-600 dark:text-rose-400">
                              Sai {q.wrong_rate}%
                            </span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-rose-100 dark:bg-rose-950/40 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-emerald-500"
                              style={{ width: `${q.correct_rate}%` }}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Modal xem chi tiết bài làm của thí sinh (PB13) */}
        {attemptModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
            <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 px-5 py-4">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {attemptDetail
                      ? `Bài làm của ${attemptDetail.student_name}`
                      : "Chi tiết bài làm thí sinh"}
                  </h3>
                  {attemptDetail && (
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      {attemptDetail.student_email} • Điểm: {attemptDetail.score}/{attemptDetail.max_score} • Đúng {attemptDetail.total_correct} / Sai {attemptDetail.total_wrong}
                      {attemptDetail.violation_count > 0
                        ? ` • ${attemptDetail.violation_count} cảnh báo giám sát`
                        : ""}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setAttemptModalOpen(false)}
                  aria-label="Đóng chi tiết bài làm"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {attemptDetailLoading ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    Đang tải chi tiết bài làm...
                  </div>
                ) : attemptDetailError ? (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                    {attemptDetailError}
                  </div>
                ) : attemptDetail ? (
                  attemptDetail.items.map((item) => (
                    <div
                      key={item.question_id}
                      className={`rounded-xl border p-4 space-y-3 ${
                        item.is_correct
                          ? "border-emerald-200/80 bg-emerald-50/30 dark:border-emerald-900/50 dark:bg-emerald-950/10"
                          : "border-rose-200/80 bg-rose-50/30 dark:border-rose-900/50 dark:bg-rose-950/10"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white leading-relaxed">
                          <span className="font-bold text-indigo-600 dark:text-indigo-400 mr-1.5">
                            Câu {item.order}:
                          </span>
                          <MathText text={item.content} />
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            item.is_correct
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                              : item.answered
                                ? "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                                : "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          {item.is_correct
                            ? "Đúng"
                            : item.answered
                              ? "Sai"
                              : "Bỏ trống"}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {item.options.map((opt) => {
                          const isSelected = item.selected_option_id === opt._id;
                          let optStyle =
                            "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300";
                          if (opt.is_correct) {
                            optStyle =
                              "border-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 font-semibold";
                          } else if (isSelected && !opt.is_correct) {
                            optStyle =
                              "border-rose-400 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200 font-semibold";
                          }
                          return (
                            <div
                              key={opt._id}
                              className={`rounded-lg border px-3 py-2 text-xs flex items-start gap-2 ${optStyle}`}
                            >
                              <span className="font-bold shrink-0">
                                {opt.option_label}.
                              </span>
                              <div className="flex-1 min-w-0">
                                <MathText text={opt.content} />
                              </div>
                              {isSelected && (
                                <span className="shrink-0 text-[10px] font-bold uppercase">
                                  (Đã chọn)
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {item.explanation && (
                        <div className="rounded-lg bg-slate-100/80 dark:bg-slate-800/70 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                          <span className="font-bold text-slate-800 dark:text-slate-100">
                            Giải thích:{" "}
                          </span>
                          <MathText text={item.explanation} />
                        </div>
                      )}
                    </div>
                  ))
                ) : null}
              </div>
            </div>
          </div>
        )}

        <ExamAiAnalyticsModal
          isOpen={openAiModal}
          onClose={() => setOpenAiModal(false)}
          examId={selectedRoom.exam_id || null}
          roomId={selectedRoom.room_id}
          examTitle={selectedRoom.exam_title}
        />
      </div>
    );
  }

  // Lớp 1: Danh sách các phòng thi để lọc & bấm Xem chi tiết
  return (
    <div className="space-y-5 pb-10">
      {/* Thanh lọc theo tên bài thi & phòng thi */}
      <div className="border border-slate-200/80 dark:border-slate-800 p-3 rounded-xl bg-white dark:bg-slate-900 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative flex-1">
          <span className="absolute inset-y-0 left-3 flex items-center text-slate-400 pointer-events-none">
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo tên bài thi hoặc mã phòng..."
            className="w-full text-xs pl-8 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
          />
        </div>

        <select
          value={selectedExamFilter}
          onChange={(e) => setSelectedExamFilter(e.target.value)}
          className="text-xs py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium focus:outline-none"
        >
          <option value="all">Tất cả đề thi ({examOptions.length})</option>
          {examOptions.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.title}
            </option>
          ))}
        </select>
      </div>

      {/* Bảng danh sách phòng thi */}
      <div className="border border-slate-200/80 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
        {filteredRooms.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            Không tìm thấy phòng thi phù hợp.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Phòng</th>
                  <th className="py-3 px-4">Đề thi</th>
                  <th className="py-3 px-4">Thời gian (VN)</th>
                  <th className="py-3 px-4 text-center">Đã nộp</th>
                  <th className="py-3 px-4 text-center">Điểm TB</th>
                  <th className="py-3 px-4 text-center">Tỷ lệ đạt</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filteredRooms.map((room) => (
                  <tr
                    key={room.room_id}
                    className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="py-3 px-4 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      {room.room_code}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800 dark:text-slate-200">
                      {room.exam_title}
                    </td>
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                      {formatVnDate(room.start_time)}
                    </td>
                    <td className="py-3 px-4 text-center font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {room.total_submissions}
                      {room.invited_count > 0 ? ` / ${room.invited_count}` : ""}
                    </td>
                    <td className="py-3 px-4 text-center font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {room.total_submissions > 0
                        ? `${room.average_score}/${room.max_score}`
                        : "—"}
                    </td>
                    <td className="py-3 px-4 text-center font-semibold whitespace-nowrap">
                      {room.total_submissions > 0 ? (
                        <span className="text-emerald-600 dark:text-emerald-400">
                          {room.pass_rate}%
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedRoomId(room.room_id)}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-slate-900 text-white text-xs font-medium transition cursor-pointer"
                      >
                        Xem chi tiết →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
