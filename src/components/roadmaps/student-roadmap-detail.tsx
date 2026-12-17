"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import RoadmapExamRunner from "@/components/roadmaps/roadmap-exam-runner";
import DocxViewer from "@/components/materials/docx-viewer";
import MarkdownViewer from "@/components/materials/markdown-viewer";

interface RoadmapContent {
  _id: string;
  content_type: "exam" | "practice" | "lesson";
  title: string;
  order: number;
  exam_id: string | null;
  topic_id: string | null;
  topic_name: string;
  exam_name: string;
  resource_url: string;
  file_name: string;
  completed: boolean;
  required?: boolean;
}

interface RoadmapStage {
  _id: string;
  stage_title: string;
  order: number;
  description: string;
  locked?: boolean;
  completed?: boolean;
  lock_reason?: string;
  pass_score?: number;
  contents: RoadmapContent[];
}

interface UpcomingRoom {
  _id: string;
  room_code: string;
  exam_title: string;
  start_time: string;
  end_time: string;
  status: string;
}

interface LeaderboardEntry {
  rank: number;
  student_name: string;
  completion_percentage: number;
  avg_score: number | null;
  is_current_user: boolean;
}

interface RoadmapDetailData {
  _id: string;
  title: string;
  subject_id: string;
  subject_name: string;
  description: string;
  price: number;
  cover_image: string;
  stages?: RoadmapStage[];
  contents: RoadmapContent[];
  content_count: number;
  progress_content_count: number;
  completion_percentage: number;
  completed_content_count?: number;
  chapter_unlocking?: boolean;
  upcoming_rooms?: UpcomingRoom[];
  leaderboard?: LeaderboardEntry[];
}

interface AccessError {
  code: "ENROLLMENT_REQUIRED" | "PAYMENT_REQUIRED" | string;
  message: string;
  roadmap?: {
    title: string;
    price: number;
    cover_image: string;
    pending_order_id?: string | null;
  };
}

interface PreviewPayload {
  preview_type: "pdf" | "markdown" | "docx" | "text" | "spreadsheet" | "unsupported";
  file_name: string;
  text?: string;
  html?: string;
  sheets?: Array<{ name: string; rows: string[][] }>;
}

function contentTypeLabel(type: RoadmapContent["content_type"]) {
  if (type === "exam") return "Đề thi thử";
  if (type === "practice") return "Bài tự luyện";
  return "Bài giảng / tài liệu";
}

export default function StudentRoadmapDetail({
  roadmapId,
}: {
  roadmapId: string;
}) {
  const router = useRouter();
  const [roadmap, setRoadmap] = useState<RoadmapDetailData | null>(null);
  const [accessError, setAccessError] = useState<AccessError | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);
  const [updatingContentId, setUpdatingContentId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [activeExam, setActiveExam] = useState<{ examId: string; contentId: string } | null>(null);
  const [previewLesson, setPreviewLesson] = useState<{
    title: string;
    fileName: string;
    url: string;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [previewData, setPreviewData] = useState<PreviewPayload | null>(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);

  useEffect(() => {
    let ignore = false;
    fetch(`/api/student/roadmaps/${roadmapId}`)
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data.success) {
          if (
            !ignore &&
            (data.code === "ENROLLMENT_REQUIRED" ||
              data.code === "PAYMENT_REQUIRED")
          ) {
            setAccessError({
              code: data.code,
              message: data.message,
              roadmap: data.roadmap,
            });
            return;
          }
          throw new Error(data.message || "Không thể tải lộ trình.");
        }
        if (!ignore) {
          setRoadmap(data.roadmap);
          setAccessError(null);
        }
      })
      .catch((cause: unknown) => {
        if (!ignore) {
          setError(
            cause instanceof Error ? cause.message : "Không thể tải lộ trình.",
          );
        }
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [roadmapId, reloadKey]);

  const completedCount = useMemo(
    () => roadmap?.completed_content_count ?? roadmap?.contents.filter((content) => content.completed).length ?? 0,
    [roadmap],
  );

  async function enroll() {
    setJoining(true);
    setError("");
    try {
      const response = await fetch(
        `/api/student/roadmaps/${roadmapId}/enroll`,
        { method: "POST" },
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Không thể tham gia lộ trình.");
      }
      window.dispatchEvent(new Event("pqp:notifications-updated"));
      setAccessError(null);
      setLoading(true);
      setReloadKey((key) => key + 1);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Không thể tham gia lộ trình.",
      );
    } finally {
      setJoining(false);
    }
  }

  async function purchaseRoadmap() {
    setJoining(true);
    setError("");
    try {
      const response = await fetch(
        `/api/student/roadmaps/${roadmapId}/purchase`,
        { method: "POST" },
      );
      const data = await response.json();
      if (!response.ok && response.status !== 202 && response.status !== 409) {
        throw new Error(data.message || "Không thể tạo đơn hàng thanh toán.");
      }
      if (!data.redirect_url) {
        throw new Error("Không nhận được đường dẫn thanh toán.");
      }
      router.push(data.redirect_url);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Không thể tạo đơn hàng thanh toán.",
      );
      setJoining(false);
    }
  }

  async function toggleCompletion(content: RoadmapContent) {
    setUpdatingContentId(content._id);
    setError("");
    try {
      const response = await fetch(`/api/student/roadmaps/${roadmapId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content_id: content._id,
          completed: !content.completed,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Không thể cập nhật tiến độ.");
      }
      if (roadmap?.chapter_unlocking) {
        setReloadKey((key) => key + 1);
        return;
      }
      setRoadmap((current) =>
        current
          ? {
              ...current,
              completion_percentage: data.completion_percentage,
              contents: current.contents.map((item) =>
                item._id === content._id
                  ? { ...item, completed: !content.completed }
                  : item,
              ),
            }
          : current,
      );
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Không thể cập nhật tiến độ.",
      );
    } finally {
      setUpdatingContentId(null);
    }
  }

  async function openLessonPreview(content: RoadmapContent) {
    if (!content.resource_url) return;
    setPreviewLesson({
      title: content.title,
      fileName: content.file_name || content.title,
      url: content.resource_url,
    });
    setPreviewLoading(true);
    setPreviewError("");
    setPreviewData(null);
    setActiveSheetIdx(0);
    try {
      const separator = content.resource_url.includes("?") ? "&" : "?";
      const response = await fetch(`${content.resource_url}${separator}preview=1`, {
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || "Không thể mở xem trước tài liệu.");
      }
      setPreviewData(data as PreviewPayload);
    } catch (cause) {
      setPreviewError(
        cause instanceof Error ? cause.message : "Không thể mở xem trước tài liệu.",
      );
    } finally {
      setPreviewLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white py-16 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
        Đang tải lộ trình...
      </div>
    );
  }

  if (accessError && !roadmap) {
    const isFreeJoin = accessError.code === "ENROLLMENT_REQUIRED";
    return (
      <div className="mx-auto max-w-2xl rounded-3xl border border-slate-200 bg-white p-7 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-10">
        <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-amber-50 text-2xl text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
          {isFreeJoin ? "↗" : "🔒"}
        </div>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">
          {isFreeJoin ? "Lộ trình miễn phí" : "Lộ trình có thu phí"}
        </p>
        <h2 className="mt-2 text-xl font-bold text-slate-900 dark:text-white">
          {accessError.roadmap?.title || "Chưa thể mở nội dung"}
        </h2>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-500">
          {accessError.message}
        </p>
        {error && (
          <p role="alert" className="mt-4 text-sm text-rose-600">
            {error}
          </p>
        )}
        {isFreeJoin && (
          <button
            type="button"
            disabled={joining}
            onClick={() => void enroll()}
            className="mt-6 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {joining ? "Đang đăng ký..." : "Tham gia miễn phí"}
          </button>
        )}
        {!isFreeJoin && (
          <div className="mt-5 space-y-4">
            <p className="rounded-xl bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              Giá lộ trình:{" "}
              <strong>
                {new Intl.NumberFormat("vi-VN").format(
                  accessError.roadmap?.price || 0,
                )}{" "}
                ₫
              </strong>
              . Hỗ trợ thanh toán chuyển khoản VietQR (tự động mở khóa khi nhận tiền).
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              {accessError.roadmap?.pending_order_id ? (
                <Link
                  href={`/student/orders/${accessError.roadmap.pending_order_id}`}
                  className="rounded-xl bg-amber-600 px-5 py-3 text-sm font-semibold text-white hover:bg-amber-700"
                >
                  Tiếp tục thanh toán đơn đang chờ →
                </Link>
              ) : (
                <button
                  type="button"
                  disabled={joining}
                  onClick={() => void purchaseRoadmap()}
                  className="rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {joining ? "Đang tạo đơn thanh toán..." : "Thanh toán ngay (VietQR)"}
                </button>
              )}
              <Link
                href="/student/roadmaps"
                className="inline-flex rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Quay lại danh sách
              </Link>
            </div>
          </div>
        )}
        {isFreeJoin && (
          <div className="mt-4">
            <Link
              href="/student/roadmaps"
              className="inline-flex rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Quay lại danh sách
            </Link>
          </div>
        )}
      </div>
    );
  }

  if (error && !roadmap) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
        <p role="alert">{error}</p>
        <Link
          href="/student/roadmaps"
          className="mt-3 inline-block font-semibold underline"
        >
          Quay lại danh sách lộ trình
        </Link>
      </div>
    );
  }

  if (!roadmap) return null;

  return (
    <div className="space-y-5">
      <Link
        href="/student/roadmaps"
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-500 transition hover:text-indigo-700 dark:hover:text-indigo-300"
      >
        <span aria-hidden="true">←</span> Tất cả lộ trình
      </Link>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
        >
          {error}
        </div>
      )}

      <section
        className="relative min-h-56 overflow-hidden rounded-3xl bg-gradient-to-br from-sky-600 via-indigo-600 to-violet-700 bg-cover bg-center p-6 text-white sm:p-8"
        style={
          roadmap.cover_image
            ? { backgroundImage: `url("${roadmap.cover_image}")` }
            : undefined
        }
      >
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/80 via-slate-950/50 to-slate-950/10" />
        <div className="relative z-10 max-w-3xl">
          <span className="inline-flex rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wide backdrop-blur">
            Lộ trình học tập
          </span>
          {roadmap.subject_name && (
            <span className="ml-2 inline-flex rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-bold backdrop-blur">
              {roadmap.subject_name}
            </span>
          )}
          <h2 className="mt-3 text-2xl font-bold sm:text-3xl">
            {roadmap.title}
          </h2>
          {roadmap.description && (
            <p className="mt-2 max-w-2xl whitespace-pre-line text-sm leading-6 text-white/85">
              {roadmap.description}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-4 text-xs text-white/80">
            <span>{roadmap.content_count} nội dung</span>
            <span>{completedCount} nội dung đã hoàn thành</span>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-slate-500">
              Tiến độ tổng thể
            </p>
            <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
              {roadmap.completion_percentage}%
            </p>
          </div>
          <p className="text-right text-xs text-slate-500">
            {roadmap.progress_content_count > 0
              ? `${completedCount} / ${roadmap.progress_content_count} nội dung cần hoàn thành`
              : "Không có nội dung cần đánh dấu hoàn thành"}
          </p>
        </div>
        <div
          className="mt-3 h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
          role="progressbar"
          aria-valuenow={roadmap.completion_percentage}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Tiến độ lộ trình"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-sky-500 via-indigo-500 to-violet-500 transition-all duration-500"
            style={{
              width: `${Math.min(100, roadmap.completion_percentage)}%`,
            }}
          />
        </div>
      </section>

      {roadmap.upcoming_rooms && roadmap.upcoming_rooms.length > 0 && (
        <section className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-5 dark:border-indigo-900/60 dark:bg-indigo-950/20">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Lịch phòng thi của lộ trình ({roadmap.upcoming_rooms.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Hệ thống sẽ tự động gửi thông báo nhắc trước 15 phút và khi phòng thi mở.
              </p>
            </div>
          </div>
          <div className="space-y-2.5">
            {roadmap.upcoming_rooms.map((room) => (
              <div
                key={room._id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-0.5 rounded">
                      {room.room_code}
                    </span>
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      {room.exam_title}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        room.status === "in_progress"
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                          : "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                      }`}
                    >
                      {room.status === "in_progress" ? "Đang thi" : "Phòng chờ"}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Mở phòng:{" "}
                    {room.start_time
                      ? new Date(room.start_time).toLocaleString("vi-VN", {
                          timeZone: "Asia/Ho_Chi_Minh",
                          hour: "2-digit",
                          minute: "2-digit",
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                        })
                      : "—"}{" "}
                    • Đóng:{" "}
                    {room.end_time
                      ? new Date(room.end_time).toLocaleString("vi-VN", {
                          timeZone: "Asia/Ho_Chi_Minh",
                          hour: "2-digit",
                          minute: "2-digit",
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                        })
                      : "—"}
                  </p>
                </div>
                <Link
                  href={`/student/join-room?code=${encodeURIComponent(room.room_code)}`}
                  className="inline-flex shrink-0 items-center justify-center rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 transition"
                >
                  Vào phòng →
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="mb-4">
          <h3 className="text-lg font-bold text-slate-900 dark:text-white">
            Nội dung lộ trình
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Hoàn thành nội dung theo thứ tự hoặc quay lại ôn tập bất cứ lúc nào.
          </p>
        </div>
        <div className="space-y-4">
          {(roadmap.stages && roadmap.stages.length > 0
            ? roadmap.stages
            : roadmap.contents.length > 0
              ? [
                  {
                    _id: "default-stage",
                    stage_title: "Nội dung lộ trình",
                    order: 1,
                    description: "",
                    contents: roadmap.contents,
                    locked: false, completed: false, lock_reason: "", pass_score: 7,
                  },
                ]
              : []
          ).length === 0 ? (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <p className="px-5 py-10 text-center text-sm text-slate-500">
                Lộ trình chưa có nội dung.
              </p>
            </div>
          ) : (
            (roadmap.stages && roadmap.stages.length > 0
              ? roadmap.stages
              : [
                  {
                    _id: "default-stage",
                    stage_title: "Nội dung lộ trình",
                    order: 1,
                    description: "",
                    contents: roadmap.contents,
                  },
                ]
            ).map((stage, stageIdx) => (
              <div
                key={stage._id || `stage-${stageIdx}`}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="border-b border-slate-100 bg-slate-50/80 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      {/^(giai đoạn|chương)\s*\d+/i.test(stage.stage_title.trim())
                        ? stage.stage_title
                        : `${roadmap.chapter_unlocking ? "Chương" : "Giai đoạn"} ${stageIdx + 1}: ${stage.stage_title}`}
                    </h4>
                    <span className="text-xs font-medium text-slate-500">
                      {stage.locked ? "Đang khóa" : stage.completed ? "Đã hoàn thành" : `${stage.contents.length} nội dung`}
                    </span>
                  </div>
                  {stage.description && (
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {stage.description}
                    </p>
                  )}
                  {stage.locked && <p className="mt-1 text-xs text-slate-500">{stage.lock_reason}</p>}
                  {roadmap.chapter_unlocking && !stage.locked && (
                    <p className="mt-1 text-xs text-slate-500">Điểm đạt bài test {stage.pass_score ?? 7}/10</p>
                  )}
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {stage.contents.map((content) => (
                    <article
                      key={content._id}
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:px-5"
                    >
                      <span
                        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-xs font-bold ${
                          content.completed
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                            : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                        }`}
                      >
                        {content.content_type === "exam"
                          ? "ĐT"
                          : content.content_type === "practice"
                            ? "TL"
                            : "BG"}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-slate-800 dark:text-slate-100">
                          {content.title}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {roadmap.chapter_unlocking && content.content_type === "exam" ? "Bài test cuối chương" : contentTypeLabel(content.content_type)}
                          {roadmap.chapter_unlocking && content.required && content.content_type !== "exam" ? " · Bắt buộc" : ""}
                          {content.topic_name
                            ? ` · ${content.topic_name}`
                            : ""}
                          {content.file_name ? ` · ${content.file_name}` : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                        {content.content_type === "exam" && content.exam_id && (
                          <button
                            type="button"
                            onClick={() => content.exam_id && setActiveExam({ examId: content.exam_id, contentId: content._id })}
                            className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                          >
                            {roadmap.chapter_unlocking ? "Làm bài test" : "Bắt đầu thi"}
                          </button>
                        )}
                        {content.content_type === "practice" && (
                          <Link
                            href={
                              content.topic_id
                                ? `/student/practice?topic_id=${encodeURIComponent(content.topic_id)}&subject_id=${encodeURIComponent(roadmap.subject_id)}&roadmap_id=${encodeURIComponent(roadmap._id)}&content_id=${encodeURIComponent(content._id)}`
                                : "/student/practice"
                            }
                            className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-900 dark:text-indigo-300 dark:hover:bg-indigo-950/40"
                          >
                            Làm bài tự luyện
                          </Link>
                        )}
                        {content.content_type === "lesson" &&
                          content.resource_url && (
                            <>
                              {content.resource_url.startsWith(
                                "/api/student/roadmaps/",
                              ) ? (
                                <button
                                  type="button"
                                  onClick={() => void openLessonPreview(content)}
                                  className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-900 dark:text-indigo-300 dark:hover:bg-indigo-950/40 cursor-pointer"
                                >
                                  Xem trên web
                                </button>
                              ) : (
                                <a
                                  href={content.resource_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-900 dark:text-indigo-300 dark:hover:bg-indigo-950/40"
                                >
                                  Xem tài liệu
                                </a>
                              )}
                              <a
                                href={
                                  content.resource_url.startsWith(
                                    `/api/student/roadmaps/${roadmapId}/materials/`,
                                  )
                                    ? `${content.resource_url}?download=1`
                                    : content.resource_url
                                }
                                download={content.file_name || undefined}
                                className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                              >
                                Tải xuống
                              </a>
                            </>
                          )}
                        {roadmap.chapter_unlocking && content.content_type === "lesson" && (
                          <button type="button" disabled={content.completed || updatingContentId === content._id}
                            onClick={() => void toggleCompletion(content)}
                            className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 disabled:opacity-60">
                            {content.completed ? "Đã học" : updatingContentId === content._id ? "Đang lưu..." : "Đánh dấu đã học"}
                          </button>
                        )}
                        {roadmap.chapter_unlocking ? content.content_type !== "lesson" && content.completed && (
                          <span className="text-xs font-semibold text-emerald-700">{content.content_type === "exam" ? "Đã đạt" : "Đã làm bài"}</span>
                        ) : content.content_type !== "lesson" && (
                          <button
                            type="button"
                            disabled={updatingContentId === content._id}
                            onClick={() => void toggleCompletion(content)}
                            className={`rounded-lg px-3 py-2 text-xs font-semibold transition disabled:opacity-50 ${
                              content.completed
                                ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
                                : "bg-indigo-600 text-white hover:bg-indigo-700"
                            }`}
                          >
                            {updatingContentId === content._id
                              ? "Đang lưu..."
                              : content.completed
                                ? "Đã hoàn thành"
                                : "Đánh dấu hoàn thành"}
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {roadmap.leaderboard && roadmap.leaderboard.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Bảng Xếp Hạng Học Viên Trong Lộ Trình
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Top {roadmap.leaderboard.length} học viên có tiến độ hoàn thành và điểm trung bình cao nhất
              </p>
            </div>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {roadmap.leaderboard.map((entry) => {
              const medal =
                entry.rank === 1
                  ? "🥇"
                  : entry.rank === 2
                    ? "🥈"
                    : entry.rank === 3
                      ? "🥉"
                      : `#${entry.rank}`;
              return (
                <div
                  key={`${entry.rank}-${entry.student_name}`}
                  className={`flex flex-wrap items-center justify-between gap-3 py-3 px-3 rounded-xl ${
                    entry.is_current_user
                      ? "bg-indigo-50/70 dark:bg-indigo-950/30"
                      : ""
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-8 text-center text-sm font-black text-slate-600 dark:text-slate-300 shrink-0">
                      {medal}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {entry.student_name}
                        {entry.is_current_user && (
                          <span className="ml-2 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                            Bạn
                          </span>
                        )}
                      </p>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="h-1.5 w-28 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full bg-indigo-600"
                            style={{ width: `${entry.completion_percentage}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-medium text-slate-500">
                          {entry.completion_percentage}% hoàn thành
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      {entry.avg_score !== null ? `${entry.avg_score} / 10` : "Chưa có điểm"}
                    </span>
                    <p className="text-[10px] text-slate-400">Điểm TB bài thi</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {activeExam && (
        <RoadmapExamRunner
          key={activeExam.contentId}
          roadmapId={roadmapId}
          examId={activeExam.examId}
          contentId={activeExam.contentId}
          onClose={() => {
            setActiveExam(null);
            setReloadKey((k) => k + 1);
          }}
        />
      )}

      {previewLesson && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
              <div className="min-w-0">
                <h4 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                  {previewLesson.title}
                </h4>
                <p className="truncate text-xs text-slate-500">
                  {previewLesson.fileName}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <a
                  href={`${previewLesson.url}?download=1`}
                  download={previewLesson.fileName}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  Tải xuống
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewLesson(null)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4">
              {previewLoading && (
                <div className="py-16 text-center text-sm text-slate-500">
                  Đang tải nội dung tài liệu...
                </div>
              )}

              {!previewLoading && previewError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-center text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                  <p>{previewError}</p>
                </div>
              )}

              {!previewLoading && !previewError && previewData?.preview_type === "pdf" && (
                <iframe
                  src={previewLesson.url}
                  title={previewLesson.title}
                  className="h-[72vh] w-full rounded-xl border border-slate-200 dark:border-slate-700"
                />
              )}

              {!previewLoading && !previewError && previewData?.preview_type === "markdown" && (
                <div className="max-h-[72vh] overflow-auto rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-950">
                  <MarkdownViewer content={previewData.text || ""} />
                </div>
              )}

              {!previewLoading && !previewError && previewData?.preview_type === "docx" && (
                <DocxViewer html={previewData.html || ""} />
              )}

              {!previewLoading && !previewError && previewData?.preview_type === "text" && (
                <div className="max-h-[72vh] overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed whitespace-pre-wrap text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                  {previewData.text || "(Tài liệu không có nội dung văn bản.)"}
                </div>
              )}

              {!previewLoading &&
                !previewError &&
                previewData?.preview_type === "spreadsheet" && (
                  <div className="space-y-3">
                    {previewData.sheets && previewData.sheets.length > 1 && (
                      <div className="flex flex-wrap gap-1.5">
                        {previewData.sheets.map((sheet, idx) => (
                          <button
                            key={sheet.name}
                            type="button"
                            onClick={() => setActiveSheetIdx(idx)}
                            className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                              activeSheetIdx === idx
                                ? "bg-indigo-600 text-white"
                                : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                            }`}
                          >
                            {sheet.name}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="max-h-[66vh] overflow-auto rounded-xl border border-slate-200 dark:border-slate-700">
                      <table className="w-full border-collapse text-left text-xs">
                        <tbody>
                          {(previewData.sheets?.[activeSheetIdx]?.rows || []).map(
                            (row, rIdx) => (
                              <tr
                                key={rIdx}
                                className={
                                  rIdx === 0
                                    ? "bg-slate-100 font-semibold text-slate-900 dark:bg-slate-800 dark:text-white"
                                    : "border-t border-slate-100 dark:border-slate-800"
                                }
                              >
                                {row.map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className="border-r border-slate-100 px-3 py-2 whitespace-nowrap dark:border-slate-800"
                                  >
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ),
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

              {!previewLoading &&
                !previewError &&
                previewData?.preview_type === "unsupported" && (
                  <div className="py-12 text-center text-sm text-slate-500 space-y-3">
                    <p>Định dạng tệp này chưa hỗ trợ xem trực tiếp trên trình duyệt.</p>
                    <a
                      href={`${previewLesson.url}?download=1`}
                      download={previewLesson.fileName}
                      className="inline-flex rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      Tải xuống để mở trên máy
                    </a>
                  </div>
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
