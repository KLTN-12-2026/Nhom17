"use client";

import { useEffect, useState } from "react";
import * as XLSX from "xlsx";
import ExamAiAnalyticsModal from "@/components/exams/exam-ai-analytics-modal";

type ReportScope = "exam" | "room";

interface ExamOption {
  exam_id: string;
  title: string;
  subject_name: string;
}

interface RoomOption {
  room_id: string;
  room_code: string;
  status: "waiting" | "in_progress" | "finished";
  exam_id: string;
  exam_title: string;
}

interface ReportSubmission {
  attempt_id: string;
  student_name: string;
  student_email: string;
  score: number;
  total_correct: number;
  total_wrong: number;
  duration_seconds: number;
  submit_time: string;
}

interface ReportParticipant {
  student_id: string;
  student_name: string;
  student_email: string;
  status:
    | "scored"
    | "ungraded"
    | "awaiting_room_close"
    | "revoked"
    | "attended_without_attempt"
    | "absent"
    | "not_yet_determined";
  score: number | null;
  attempt_id: string | null;
  total_correct: number | null;
  total_wrong: number | null;
}

interface ScoreReport {
  scope: ReportScope;
  id: string;
  title: string;
  exam_title: string;
  exam_id: string;
  room_id: string | null;
  room_status: RoomOption["status"] | null;
  max_score: number;
  pass_score: number;
  roster_available: boolean;
  roster_size: number;
  roster_roadmap_count: number;
  denominator: {
    registered: number | null;
    scored: number;
    ungraded: number;
    absent: number | null;
  };
  summary: {
    total_graded: number;
    average_score: number;
    lowest_score: number;
    highest_score: number;
    absent: number | null;
    ungraded: number;
    pass_rate: number;
  };
  distribution: Array<{ label: string; count: number }>;
  submissions: ReportSubmission[];
  participants: ReportParticipant[];
}

const bandColors = [
  "bg-rose-500",
  "bg-amber-500",
  "bg-sky-500",
  "bg-indigo-500",
  "bg-emerald-500",
];

const participantStatusLabels: Record<ReportParticipant["status"], string> = {
  scored: "Đã chấm, đã chốt",
  ungraded: "Chưa chấm",
  awaiting_room_close: "Chờ chốt phòng",
  revoked: "Bị đình chỉ",
  attended_without_attempt: "Đã vào phòng, chưa có bài",
  absent: "Vắng",
  not_yet_determined: "Chưa xác định",
};

export default function InstructorAnalyticsView({
  exams,
  rooms,
}: {
  exams: ExamOption[];
  rooms: RoomOption[];
}) {
  const [scope, setScope] = useState<ReportScope>(exams.length ? "exam" : "room");
  const [selectedId, setSelectedId] = useState(
    exams[0]?.exam_id || rooms[0]?.room_id || "",
  );
  const [report, setReport] = useState<ScoreReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [openAiModal, setOpenAiModal] = useState(false);

  const options = scope === "exam" ? exams : rooms;
  const hasOptions = options.length > 0;

  useEffect(() => {
    if (!selectedId || !hasOptions) return;

    let ignore = false;
    fetch(
      `/api/instructor/analytics?scope=${scope}&id=${encodeURIComponent(selectedId)}`,
      { cache: "no-store" },
    )
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data.success) {
          throw new Error(data.message || "Không thể tải báo cáo phổ điểm.");
        }
        return data.report as ScoreReport;
      })
      .then((data) => {
        if (!ignore) setReport(data);
      })
      .catch((error: unknown) => {
        if (!ignore) {
          setReport(null);
          setErrorMessage(
            error instanceof Error ? error.message : "Không thể tải báo cáo phổ điểm.",
          );
        }
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });

    return () => {
      ignore = true;
    };
  }, [scope, selectedId, hasOptions]);

  const handleScopeChange = (nextScope: ReportScope) => {
    if (nextScope === scope) return;
    const selectionExists =
      nextScope === "exam"
        ? exams.some((exam) => exam.exam_id === selectedId)
        : rooms.some((room) => room.room_id === selectedId);
    setScope(nextScope);
    setReport(null);
    setLoading(true);
    setErrorMessage("");
    if (!selectionExists) {
      setSelectedId(
        nextScope === "exam"
          ? exams[0]?.exam_id || ""
          : rooms[0]?.room_id || "",
      );
    }
  };

  const handleExportExcel = () => {
    if (!report || report.submissions.length === 0) return;
    const rows = report.submissions.map((submission, index) => ({
      STT: index + 1,
      "Họ và tên": submission.student_name,
      Email: submission.student_email,
      "Điểm số": submission.score,
      "Thang điểm": report.max_score,
      "Số câu đúng": submission.total_correct,
      "Số câu sai": submission.total_wrong,
      "Thời gian (giây)": submission.duration_seconds,
      "Thời điểm nộp": new Date(submission.submit_time).toLocaleString("vi-VN"),
    }));
    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "BangDiem");
    const safeTitle = report.title
      .replace(/[^a-zA-Z0-9\u00C0-\u1EF9\s_-]/g, "")
      .trim()
      .slice(0, 40);
    XLSX.writeFile(workbook, `PhoDiem_${safeTitle || "BaoCao"}.xlsx`);
  };

  if (exams.length === 0 && rooms.length === 0) {
    return (
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center shadow-xs">
        <div className="text-3xl mb-3">📊</div>
        <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
          Chưa có đề thi hoặc phòng thi để thống kê
        </h2>
      </div>
    );
  }

  const maxBandCount = Math.max(1, ...(report?.distribution.map((band) => band.count) || []));

  return (
    <div className="space-y-6 pb-10">
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="flex-1 space-y-3">
            <div className="flex gap-2" role="group" aria-label="Phạm vi báo cáo">
              {(["exam", "room"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => handleScopeChange(value)}
                  disabled={value === "exam" ? exams.length === 0 : rooms.length === 0}
                  aria-pressed={scope === value}
                  className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                    scope === value
                      ? "bg-indigo-600 text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                  } disabled:opacity-40`}
                >
                  {value === "exam" ? "Theo đề thi" : "Theo phòng thi"}
                </button>
              ))}
            </div>
            <label
              htmlFor="analytics-report-select"
              className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
            >
              {scope === "exam" ? "Chọn đề thi" : "Chọn phòng thi"}
            </label>
            <select
              id="analytics-report-select"
              value={selectedId}
              onChange={(event) => {
                setSelectedId(event.target.value);
                setReport(null);
                setLoading(true);
                setErrorMessage("");
              }}
              disabled={!hasOptions}
              className="w-full max-w-2xl rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:text-white"
            >
              {scope === "exam"
                ? exams.map((exam) => (
                    <option key={exam.exam_id} value={exam.exam_id}>
                      {exam.title} — {exam.subject_name}
                    </option>
                  ))
                : rooms.map((room) => (
                    <option key={room.room_id} value={room.room_id}>
                      {room.room_code} — {room.exam_title} (
                      {room.status === "finished"
                        ? "Đã kết thúc"
                        : room.status === "in_progress"
                          ? "Đang thi"
                          : "Chờ thi"}
                      )
                    </option>
                  ))}
            </select>
          </div>

          {report && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={report.submissions.length === 0}
                className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 disabled:opacity-40"
              >
                📥 Xuất Excel bảng điểm
              </button>
              <button
                type="button"
                onClick={() => setOpenAiModal(true)}
                className="rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-4 py-2.5 text-xs font-bold text-white"
              >
                🤖 Phân tích AI
              </button>
            </div>
          )}
        </div>
      </section>

      {errorMessage && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {errorMessage}
        </div>
      )}
      {loading && (
        <div aria-live="polite" className="rounded-xl bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
          Đang tải báo cáo từ dữ liệu hệ thống...
        </div>
      )}

      {!loading && report && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
              {report.title}
            </h2>
            <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
              {report.room_status === "finished"
                ? "Phòng đã chốt"
                : report.room_status
                  ? "Phòng chưa kết thúc — chỉ hiển thị điểm đã chốt"
                  : "Điểm phòng chỉ tính sau khi phòng kết thúc"}
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard
              label="Tổng bài đã chấm"
              value={report.summary.total_graded}
              hint={`Mẫu số điểm: ${report.denominator.scored} bài đã chốt`}
            />
            <MetricCard
              label="Điểm trung bình"
              value={report.summary.average_score}
              suffix={`/ ${report.max_score}`}
              hint={`Tính trên ${report.denominator.scored} bài đã chốt`}
              accent="text-indigo-600 dark:text-indigo-400"
            />
            <MetricCard
              label="Số bài vắng"
              value={report.summary.absent ?? "—"}
              hint={
                report.summary.absent === null
                  ? "Chưa đủ dữ liệu roster hoặc phòng chưa kết thúc"
                  : `Roster: ${report.denominator.registered ?? 0} học viên đăng ký`
              }
              accent="text-rose-600 dark:text-rose-400"
            />
            <MetricCard
              label="Số bài chưa chấm"
              value={report.summary.ungraded}
              hint="Bài in_progress; chưa tính vào phổ điểm đã chốt"
              accent="text-amber-600 dark:text-amber-400"
            />
          </div>

          {!report.roster_available ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              Chưa có lộ trình chứa đề thi này để xác định roster vắng; chỉ số vắng được để trống, không suy đoán từ số bài làm.
            </p>
          ) : (
            <p className="text-xs text-slate-500">
              {report.roster_roadmap_count > 0
                ? `Roster lấy từ ${report.roster_roadmap_count} lộ trình chứa đề thi; `
                : "Roster lấy từ danh sách thí sinh được mời vào phòng thi; "}
              {report.denominator.registered} học viên duy nhất đã đăng ký. Mỗi học viên
              chỉ có tối đa một kết quả trong báo cáo.
            </p>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xs space-y-4">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Phổ điểm (quy đổi thang 10)
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Tỷ lệ dùng mẫu số {report.denominator.scored} bài đã chấm; điểm 0 và 10
                  nằm trong các khoảng đầu/cuối.
                </p>
              </div>
              {report.distribution.map((band, index) => {
                const percentage = report.denominator.scored
                  ? Math.round((band.count / report.denominator.scored) * 100)
                  : 0;
                const width = Math.round((band.count / maxBandCount) * 100);
                return (
                  <div key={band.label} className="space-y-1">
                    <div className="flex justify-between gap-2 text-xs font-semibold">
                      <span className="text-slate-700 dark:text-slate-300">{band.label}</span>
                      <span className="shrink-0 text-slate-500">
                        {band.count} bài ({percentage}%)
                      </span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full ${bandColors[index]}`}
                        style={{ width: `${width}%` }}
                      />
                    </div>
                  </div>
                );
              })}
              <div className="border-t border-slate-100 dark:border-slate-800 pt-3 text-xs text-slate-500">
                Tổng trên biểu đồ: {report.distribution.reduce((sum, band) => sum + band.count, 0)} /{" "}
                {report.denominator.scored} bài đã chốt.
              </div>
            </section>

            <section className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xs">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Đối chiếu roster &amp; kết quả ({report.participants.length})
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Đã chấm: {report.denominator.scored} · Chưa chấm: {report.denominator.ungraded} · Vắng:{" "}
                    {report.denominator.absent ?? "chưa xác định"}
                  </p>
                </div>
                <span className="text-xs text-slate-500">
                  Tỷ lệ đạt {report.summary.pass_rate}% trên {report.denominator.scored} bài đã chốt
                </span>
              </div>
              {report.participants.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 py-10 text-center text-xs text-slate-500">
                  Chưa có dữ liệu đối chiếu trong phạm vi này.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        <th className="pb-2.5 pr-3">Thí sinh</th>
                        <th className="pb-2.5 pr-3">Trạng thái</th>
                        <th className="pb-2.5 pr-3">Đúng / Sai</th>
                        <th className="pb-2.5 text-right">Điểm đã chốt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {report.participants.map((participant) => (
                        <tr key={participant.student_id}>
                          <td className="py-3 pr-3">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {participant.student_name}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {participant.student_email}
                            </div>
                          </td>
                          <td className="py-3 pr-3">
                            <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                              {participantStatusLabels[participant.status]}
                            </span>
                          </td>
                          <td className="py-3 pr-3">
                            {participant.total_correct === null ? (
                              "—"
                            ) : (
                              <>
                                <span className="text-emerald-600">{participant.total_correct} đúng</span>
                                {" / "}
                                <span className="text-rose-600">{participant.total_wrong} sai</span>
                              </>
                            )}
                          </td>
                          <td className="py-3 text-right font-black text-indigo-600 dark:text-indigo-400">
                            {participant.score === null
                              ? "—"
                              : `${participant.score} / ${report.max_score}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </>
      )}

      <ExamAiAnalyticsModal
        isOpen={openAiModal}
        onClose={() => setOpenAiModal(false)}
        examId={report?.exam_id || null}
        roomId={report?.room_id || null}
        examTitle={report?.exam_title}
      />
    </div>
  );
}

function MetricCard({
  label,
  value,
  hint,
  suffix,
  accent = "text-slate-900 dark:text-white",
}: {
  label: string;
  value: string | number;
  hint: string;
  suffix?: string;
  accent?: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
      <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
        {label}
      </span>
      <div className={`mt-1 text-2xl sm:text-3xl font-black ${accent}`}>
        {value}{" "}
        {suffix && <span className="text-xs font-normal text-slate-400">{suffix}</span>}
      </div>
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
    </div>
  );
}
