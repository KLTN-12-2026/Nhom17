"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import * as XLSX from "xlsx";
import ExamAiAnalyticsModal from "@/components/exams/exam-ai-analytics-modal";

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
                      <th className="pb-2.5 text-right">Nộp lúc</th>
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
                        <td className="py-2.5 text-right text-slate-500 text-[11px]">
                          {formatVnDate(sub.submit_time)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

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
