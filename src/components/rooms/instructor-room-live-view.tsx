"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";

interface CandidateRecord {
  _id?: string;
  user_id: {
    _id: string;
    name: string;
    email: string;
  } | null;
  joined_at: string;
  connection_status: "connected" | "disconnected" | "submitted";
  camera_status?:
    | "not_checked"
    | "camera"
    | "demo"
    | "no_device"
    | "permission_denied"
    | "busy"
    | "unsupported"
    | "skipped";
}

interface CandidateViolation {
  _id?: string;
  violation_type: string;
  violation_time: string;
  violation_count: number;
  evidence_detail?: string;
  has_evidence?: boolean;
  description?: string;
  review_status?: "pending" | "confirmed" | "false_positive";
  reviewed_at?: string | null;
}

interface StudentAttemptInfo {
  attempt_id: string;
  status: "in_progress" | "submitted" | "revoked" | "timed_out";
  answered_count: number;
  total_questions: number;
  score: number;
  total_correct: number;
  total_wrong: number;
  start_time: string;
  submit_time: string | null;
  duration_seconds: number;
  violations_count?: number;
  violations?: CandidateViolation[];
}

interface RoomDetail {
  _id: string;
  room_code: string;
  status: "waiting" | "in_progress" | "finished";
  start_time: string;
  end_time: string;
  invited_students?: string[];
  camera_required: boolean;
  demo_mode: boolean;
  candidates: CandidateRecord[];
  exam_id?: {
    _id: string;
    title: string;
    duration_minutes: number;
    total_questions: number;
    max_score: number;
    pass_score: number;
    subject_id?: {
      subject_name: string;
    } | null;
  } | null;
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${String(mins).padStart(
      2,
      "0"
    )}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function getViolationLabel(type: string): string {
  switch (type) {
    case "tab_switch":
      return "Rời khỏi tab thi";
    case "window_blur":
      return "Mất tiêu điểm cửa sổ";
    case "fullscreen_exit":
      return "Thoát toàn màn hình";
    case "devtools_open":
      return "Mở F12 / DevTools";
    case "no_face":
      return "Không thấy khuôn mặt";
    case "multiple_faces":
      return "Nhiều người trong camera";
    case "looking_away":
      return "Nhìn lệch màn hình";
    case "prohibited_item":
      return "Phát hiện vật dụng cấm";
    case "copy_paste_attempt":
      return "Thao tác sao chép/dán";
    default:
      return type || "Vi phạm";
  }
}

function getCameraStatusLabel(status?: CandidateRecord["camera_status"]): string {
  switch (status) {
    case "camera":
      return "Webcam thật";
    case "demo":
      return "Video mẫu Demo";
    case "no_device":
      return "Không có camera";
    case "permission_denied":
      return "Bị từ chối quyền";
    case "busy":
      return "Camera đang bận";
    case "unsupported":
      return "Không hỗ trợ camera";
    case "skipped":
      return "Đã bỏ qua theo cấu hình";
    default:
      return "Chưa kiểm tra";
  }
}

export default function InstructorRoomLiveView({
  roomId,
}: {
  roomId: string;
}) {
  const [room, setRoom] = useState<RoomDetail | null>(null);
  const [attemptsByStudent, setAttemptsByStudent] = useState<
    Record<string, StudentAttemptInfo>
  >({});
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [candidateActionLoading, setCandidateActionLoading] = useState<string | null>(null);
  const [reviewLoadingId, setReviewLoadingId] = useState<string | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  // Modal xem bằng chứng ảnh chụp vi phạm
  const [selectedEvidence, setSelectedEvidence] = useState<{
    candidateName: string;
    snapshot: string;
    violationType: string;
    time: string;
    description: string;
  } | null>(null);

  // Modal xem toàn bộ lịch sử vi phạm của thí sinh
  const [selectedStudentHistory, setSelectedStudentHistory] = useState<{
    studentName: string;
    candidateId: string;
  } | null>(null);

  const applyRoomPayload = useCallback(
    (data: {
      room: RoomDetail;
      attemptsByStudent?: Record<string, StudentAttemptInfo>;
      server_now?: string;
    }) => {
      setRoom(data.room);
      setAttemptsByStudent(data.attemptsByStudent || {});
      if (data.server_now) {
        const offset = new Date(data.server_now).getTime() - Date.now();
        setServerOffsetMs(offset);
        if (data.room.status === "in_progress") {
          setRemainingSeconds(
            Math.max(
              0,
              Math.floor(
                (new Date(data.room.end_time).getTime() -
                  new Date(data.server_now).getTime()) /
                1000
              )
            )
          );
        }
      }
    },
    []
  );

  const fetchRoomState = useCallback(async () => {
    try {
      const res = await fetch(`/api/instructor/rooms/${roomId}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.message || "Không thể tải dữ liệu phòng thi");
        return;
      }
      applyRoomPayload(data);
    } catch {
      setErrorMsg("Mất kết nối tạm thời với máy chủ.");
    } finally {
      setLoading(false);
    }
  }, [roomId, applyRoomPayload]);

  const roomStatus = room?.status;

  // Tải lần đầu + polling đồng bộ mỗi 2 giây khi phòng chưa kết thúc
  useEffect(() => {
    let ignore = false;

    const loadOnce = () => {
      fetch(`/api/instructor/rooms/${roomId}`, { cache: "no-store" })
        .then(async (res) => ({ ok: res.ok, data: await res.json() }))
        .then(({ ok, data }) => {
          if (ignore) return;
          if (!ok || !data.success) {
            setErrorMsg(data.message || "Không thể tải dữ liệu phòng thi");
            return;
          }
          applyRoomPayload(data);
        })
        .catch(() => {
          if (!ignore) {
            setErrorMsg("Mất kết nối tạm thời với máy chủ.");
          }
        })
        .finally(() => {
          if (!ignore) setLoading(false);
        });
    };

    loadOnce();
    const interval = setInterval(() => {
      if (roomStatus !== "finished" && (typeof document === "undefined" || !document.hidden)) {
        loadOnce();
      }
    }, 4000);

    return () => {
      ignore = true;
      clearInterval(interval);
    };
  }, [roomId, roomStatus, applyRoomPayload]);

  // Đồng hồ đếm ngược thời gian thực khi phòng đang thi
  useEffect(() => {
    if (!room || room.status !== "in_progress") return;

    const updateTimer = () => {
      const nowServerMs = Date.now() + serverOffsetMs;
      const diffSec = Math.max(
        0,
        Math.floor((new Date(room.end_time).getTime() - nowServerMs) / 1000)
      );
      setRemainingSeconds(diffSec);
    };

    const timer = setInterval(updateTimer, 500);
    return () => clearInterval(timer);
  }, [room, serverOffsetMs]);

  const handleRoomAction = async (action: "start" | "finish") => {
    if (action === "finish") {
      const ok = window.confirm(
        "Xác nhận kết thúc ca thi? Toàn bộ bài thi đang làm dở sẽ tự động được thu và chấm điểm ngay lập tức."
      );
      if (!ok) return;
    }

    setActionLoading(true);
    setErrorMsg("");
    try {
      const res = await fetch(`/api/instructor/rooms/${roomId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.message || "Không thể thực hiện thao tác.");
        return;
      }
      await fetchRoomState();
    } catch {
      setErrorMsg("Lỗi kết nối máy chủ khi điều khiển phòng thi.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleCandidateAction = async (
    candidateId: string,
    attemptId: string,
    action: "revoke_candidate" | "warn_candidate",
    candidateName: string
  ) => {
    if (action === "revoke_candidate") {
      const ok = window.confirm(
        `Xác nhận ĐÌNH CHỈ THI đối với thí sinh "${candidateName}"?\n\nBài thi sẽ bị thu hồi và thí sinh sẽ bị đình chỉ thi theo quy chế phòng thi.`
      );
      if (!ok) return;
    }

    setCandidateActionLoading(candidateId + "_" + action);
    try {
      const res = await fetch(`/api/instructor/rooms/${roomId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          candidate_id: candidateId,
          attempt_id: attemptId,
          message:
            action === "warn_candidate"
              ? "Giám thị nhắc nhở: Thí sinh vui lòng tập trung vào màn hình làm bài, không nhìn lệch hoặc che camera!"
              : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        alert(data.message || "Không thể thực hiện thao tác");
        return;
      }
      await fetchRoomState();
    } catch {
      alert("Lỗi kết nối máy chủ");
    } finally {
      setCandidateActionLoading(null);
    }
  };

  const handleReviewViolation = async (
    attemptId: string,
    violationId: string,
    reviewStatus: "confirmed" | "false_positive"
  ) => {
    const loadingKey = `${violationId}_${reviewStatus}`;
    setReviewLoadingId(loadingKey);
    try {
      const res = await fetch(`/api/instructor/rooms/${roomId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "review_violation",
          attempt_id: attemptId,
          violation_id: violationId,
          review_status: reviewStatus,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.message || "Không thể cập nhật kết quả rà soát.");
        return;
      }
      await fetchRoomState();
    } catch {
      setErrorMsg("Lỗi kết nối máy chủ khi rà soát cảnh báo.");
    } finally {
      setReviewLoadingId(null);
    }
  };

  // Khử trùng lặp thí sinh trong phòng (tránh thí sinh bị nhân đôi dòng do re-join hoặc đa tab)
  // Đặt trước các câu lệnh early-return để tuân thủ quy tắc Rules of Hooks của React
  const candidates = React.useMemo(() => {
    const raw = room?.candidates || [];
    const map = new Map<string, CandidateRecord>();
    for (const cand of raw) {
      const uid = cand.user_id?._id ? String(cand.user_id._id) : cand._id ? String(cand._id) : "";
      if (!uid) continue;
      const existing = map.get(uid);
      if (!existing) {
        map.set(uid, cand);
      } else {
        // Ưu tiên trạng thái tích cực: connected > submitted > disconnected
        if (
          cand.connection_status === "connected" ||
          (cand.connection_status === "submitted" && existing.connection_status !== "connected")
        ) {
          map.set(uid, cand);
        }
      }
    }
    return Array.from(map.values());
  }, [room?.candidates]);

  if (loading) {
    return (
      <div className="py-20 text-center bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
        <div className="inline-block w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-xs text-slate-500">Đang kết nối phòng điều phối trực tuyến...</p>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="py-16 text-center bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-4">
        <p className="text-sm font-bold text-rose-600 mb-3">
          {errorMsg || "Không tìm thấy phòng thi."}
        </p>
        <Link
          href="/instructor/rooms"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"
        >
          ← Quay lại danh sách phòng thi
        </Link>
      </div>
    );
  }

  const exam = room.exam_id;
  const totalQuestions = exam?.total_questions || 0;

  const submittedCount = candidates.filter((c) => {
    const uid = c.user_id?._id ? String(c.user_id._id) : "";
    const att = uid ? attemptsByStudent[uid] : undefined;
    return (
      c.connection_status === "submitted" ||
      att?.status === "submitted" ||
      att?.status === "timed_out" ||
      att?.status === "revoked"
    );
  }).length;

  const displayedSeconds =
    room.status === "waiting"
      ? Math.max(
        60,
        Math.round(
          (new Date(room.end_time).getTime() -
            new Date(room.start_time).getTime()) /
          1000
        )
      )
      : room.status === "in_progress"
        ? remainingSeconds
        : 0;
  const selectedAttempt = selectedStudentHistory
    ? attemptsByStudent[selectedStudentHistory.candidateId]
    : undefined;
  const selectedViolations = [...(selectedAttempt?.violations || [])].sort(
    (left, right) =>
      new Date(left.violation_time).getTime() -
      new Date(right.violation_time).getTime()
  );

  return (
    <div className="space-y-6">
      {/* Banner điều phối phòng thi */}
      <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950 text-white p-6 sm:p-8 border border-slate-800 shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/instructor/rooms"
                className="text-xs font-medium text-slate-300 hover:text-white transition"
              >
                ← Danh sách phòng
              </Link>
              <span className="text-slate-600">/</span>
              {room.demo_mode && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-amber-500/20 text-amber-200 border border-amber-400/40">
                  DEMO
                </span>
              )}
              {room.status === "waiting" && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-400/30">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                  Đang mở phòng chờ thí sinh
                </span>
              )}
              {room.status === "in_progress" && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                  Ca thi đang diễn ra (Live)
                </span>
              )}
              {room.status === "finished" && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-500/20 text-slate-300 border border-slate-500/30">
                  Đã kết thúc ca thi
                </span>
              )}
            </div>

            <h2 className="text-xl sm:text-2xl font-black tracking-tight">
              Phòng {room.room_code}
            </h2>
            <p className="text-xs sm:text-sm text-slate-300">
              Đề thi: <strong className="text-white font-semibold">{exam?.title || "Đề thi trực tuyến"}</strong> • {totalQuestions} câu • Thang điểm {exam?.max_score || 10}
            </p>
            {(() => {
              const invitedIds = Array.isArray(room.invited_students)
                ? room.invited_students.map((id) => String(id))
                : [];
              const uniqueCandidateIds = new Set(
                (room.candidates || [])
                  .map((c) => (c.user_id?._id ? String(c.user_id._id) : ""))
                  .filter(Boolean)
              );
              const joinedCount =
                invitedIds.length > 0
                  ? invitedIds.filter((id) => uniqueCandidateIds.has(id)).length
                  : uniqueCandidateIds.size;
              const isFull = invitedIds.length > 0 && joinedCount >= invitedIds.length;
              return (
                <p className="text-xs text-slate-300">
                  Thí sinh đã vào:{" "}
                  <strong className="text-white font-semibold">
                    {joinedCount}
                    {invitedIds.length > 0 ? ` / ${invitedIds.length}` : ""}
                  </strong>
                  {isFull && (
                    <span className="ml-2 text-emerald-400 font-medium">(Đã đủ)</span>
                  )}
                </p>
              );
            })()}
            <p className="text-xs text-slate-400">
              Lịch thi (VN):{" "}
              <span className="text-slate-200 font-medium">
                {new Date(room.start_time).toLocaleString("vi-VN", {
                  timeZone: "Asia/Ho_Chi_Minh",
                  hour: "2-digit",
                  minute: "2-digit",
                  day: "2-digit",
                  month: "2-digit",
                  year: "numeric",
                })}
              </span>
              {" – "}
              <span className="text-slate-200 font-medium">
                {new Date(room.end_time).toLocaleString("vi-VN", {
                  timeZone: "Asia/Ho_Chi_Minh",
                  hour: "2-digit",
                  minute: "2-digit",
                  day: "2-digit",
                  month: "2-digit",
                  year: "numeric",
                })}
              </span>
            </p>
          </div>

          {/* Đồng hồ & Nút điều phối chính */}
          <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 shrink-0">
            <div className="px-5 py-3 rounded-2xl bg-white/10 border border-white/15 text-center min-w-[170px]">
              <span className="block text-[10px] uppercase tracking-wider text-slate-300 font-semibold">
                {room.status === "waiting"
                  ? "Thời lượng dự kiến"
                  : room.status === "in_progress"
                    ? "Thời gian còn lại"
                    : "Trạng thái thời gian"}
              </span>
              <span
                className={`font-mono text-2xl sm:text-3xl font-black tracking-tight ${room.status === "in_progress" && displayedSeconds <= 60
                  ? "text-rose-400 animate-pulse"
                  : "text-white"
                  }`}
              >
                {room.status === "finished"
                  ? "00:00"
                  : formatCountdown(displayedSeconds)}
              </span>
            </div>

            {room.status === "waiting" && (
              <div className="px-4 py-2 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-200 text-xs font-medium text-center">
                Phòng tự động mở đúng giờ hẹn
              </div>
            )}

            {room.status === "in_progress" && (
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => handleRoomAction("finish")}
                className="px-6 py-3 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs sm:text-sm shadow-lg shadow-rose-500/25 transition cursor-pointer disabled:opacity-60"
              >
                {actionLoading
                  ? "Đang thu bài..."
                  : "■ Thu Bài & Kết Thúc Ca Thi"}
              </button>
            )}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-800 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* Bảng thí sinh thời gian thực */}
      <div className="border border-slate-200/80 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Danh Sách Thí Sinh Trong Phòng ({candidates.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Tự động cập nhật trạng thái làm bài và camera mỗi 2 giây. Chọn thí sinh để xem dòng thời gian cá nhân.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold">
              Đã nộp: {submittedCount} / {candidates.length}
            </span>
          </div>
        </div>

        {candidates.length === 0 ? (
          <div className="py-16 text-center px-4">
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Chưa có thí sinh nào tham gia phòng thi
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Hãy chia sẻ mã PIN{" "}
              <strong className="font-mono text-slate-900 dark:text-white">
                {room.room_code}
              </strong>{" "}
              hoặc đường dẫn mời cho học viên để họ vào phòng chờ.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-3">#</th>
                  <th className="px-5 py-3">Học viên</th>
                  <th className="px-5 py-3">Trạng thái</th>
                  <th className="px-5 py-3">Camera / Timeline cá nhân</th>
                  <th className="px-5 py-3">Tiến độ làm bài</th>
                  <th className="px-5 py-3 text-right">Điểm số</th>
                  <th className="px-5 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {candidates.map((cand, idx) => {
                  const u = cand.user_id;
                  const uid = u?._id ? String(u._id) : cand._id ? String(cand._id) : String(idx);
                  const attempt = u?._id ? attemptsByStudent[String(u._id)] : undefined;

                  const isFinishedAttempt =
                    attempt?.status === "submitted" ||
                    attempt?.status === "timed_out" ||
                    attempt?.status === "revoked" ||
                    cand.connection_status === "submitted";

                  const qTotal = attempt?.total_questions || totalQuestions;
                  const answered = attempt?.answered_count || 0;
                  const pct =
                    qTotal > 0 ? Math.round((answered / qTotal) * 100) : 0;
                  const rawVCount = attempt?.violations_count || 0;
                  const vCount = Math.min(rawVCount, 3);

                  return (
                    <tr
                      key={uid}
                      className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition"
                    >
                      <td className="px-5 py-3.5 text-slate-400 font-medium">
                        {idx + 1}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {u?.name || "Học viên"}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {u?.email || ""}
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        {attempt?.status === "revoked" ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-300 dark:border-rose-800">
                            ⛔ Đình chỉ thi
                          </span>
                        ) : isFinishedAttempt ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800">
                            ✓ {attempt?.status === "timed_out" ? "Hết giờ (Đã thu)" : "Đã nộp bài"}
                          </span>
                        ) : cand.connection_status === "disconnected" ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                            Mất kết nối
                          </span>
                        ) : attempt?.status === "in_progress" ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800">
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
                            Đang làm bài
                          </span>
                        ) : room.status === "waiting" ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                            Sẵn sàng tại phòng chờ
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                            Chưa vào đề
                          </span>
                        )}
                      </td>

                      {/* Camera status and per-candidate timeline */}
                      <td className="px-5 py-3.5">
                        <div className="flex flex-col items-start gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              cand.camera_status === "camera"
                                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                                : cand.camera_status === "demo"
                                  ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                                  : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                            }`}
                          >
                            {room.demo_mode ? "DEMO • " : ""}
                            {getCameraStatusLabel(cand.camera_status)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedStudentHistory({
                                studentName: u?.name || "Học viên",
                                candidateId: uid,
                              })
                            }
                            className={`text-[11px] font-bold cursor-pointer ${
                              vCount > 0
                                ? "text-amber-700 dark:text-amber-300"
                                : "text-blue-600 dark:text-blue-400"
                            }`}
                          >
                            Xem dòng thời gian ({vCount})
                          </button>
                        </div>
                      </td>

                      <td className="px-5 py-3.5 min-w-[140px]">
                        <div className="flex items-center gap-2.5">
                          <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${isFinishedAttempt
                                ? "bg-emerald-500"
                                : "bg-blue-600"
                                }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 w-14 text-right">
                            {answered}/{qTotal}
                          </span>
                        </div>
                      </td>

                      <td className="px-5 py-3.5 text-right font-bold">
                        {isFinishedAttempt && attempt ? (
                          <span
                            className={
                              attempt.score >= (exam?.pass_score || 5)
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }
                          >
                            {attempt.score} / {exam?.max_score || 10}
                          </span>
                        ) : (
                          <span className="text-slate-400 font-normal">—</span>
                        )}
                      </td>

                      {/* Cột Thao tác giám thị */}
                      <td className="px-5 py-3.5 text-right">
                        {attempt && attempt.status === "in_progress" ? (
                          <div className="flex items-center gap-1.5 justify-end">
                            <button
                              type="button"
                              disabled={candidateActionLoading === `${uid}_warn_candidate`}
                              onClick={() =>
                                handleCandidateAction(
                                  uid,
                                  attempt.attempt_id,
                                  "warn_candidate",
                                  u?.name || "Học viên"
                                )
                              }
                              className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[11px] font-semibold transition cursor-pointer disabled:opacity-50"
                              title="Gửi cảnh cáo nhắc nhở thí sinh"
                            >
                              {candidateActionLoading === `${uid}_warn_candidate` ? "..." : "Cảnh cáo"}
                            </button>
                            <button
                              type="button"
                              disabled={candidateActionLoading === `${uid}_revoke_candidate`}
                              onClick={() =>
                                handleCandidateAction(
                                  uid,
                                  attempt.attempt_id,
                                  "revoke_candidate",
                                  u?.name || "Học viên"
                                )
                              }
                              className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                              title="Đình chỉ thi thí sinh này"
                            >
                              {candidateActionLoading === `${uid}_revoke_candidate` ? "..." : "Đình chỉ"}
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Phóng To Bằng Chứng Ảnh Chụp (Evidence Modal) */}
      {selectedEvidence && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  Ảnh Chụp Bằng Chứng Vi Phạm
                </h3>
                <p className="text-xs text-slate-500">
                  Thí sinh: <strong className="text-slate-800 dark:text-slate-200">{selectedEvidence.candidateName}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvidence(null)}
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center font-bold text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="relative rounded-2xl overflow-hidden bg-black flex items-center justify-center border border-slate-800">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={selectedEvidence.snapshot}
                alt="Bằng chứng vi phạm"
                className="w-full max-h-80 object-contain"
              />
            </div>

            <div className="space-y-1.5 text-xs">
              <p className="text-slate-600 dark:text-slate-300">
                <strong>Hành vi phát hiện:</strong>{" "}
                <span className="font-bold text-rose-600 dark:text-rose-400">
                  {getViolationLabel(selectedEvidence.violationType)}
                </span>
              </p>
              <p className="text-slate-600 dark:text-slate-300">
                <strong>Mô tả chi tiết:</strong> {selectedEvidence.description}
              </p>
              {selectedEvidence.time && (
                <p className="text-slate-400 text-[11px]">
                  Thời gian ghi nhận: {new Date(selectedEvidence.time).toLocaleTimeString("vi-VN")} - {new Date(selectedEvidence.time).toLocaleDateString("vi-VN")}
                </p>
              )}
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedEvidence(null)}
                className="px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer hover:opacity-90 transition"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Per-candidate proctoring timeline */}
      {selectedStudentHistory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs">
          <div className="w-full max-w-xl rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  Dòng thời gian giám sát cá nhân
                </h3>
                <p className="text-xs text-slate-500">
                  Thí sinh: <strong className="text-slate-800 dark:text-slate-200">{selectedStudentHistory.studentName}</strong> (
                  {selectedViolations.length} cảnh báo)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStudentHistory(null)}
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center font-bold text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {selectedViolations.length === 0 ? (
                <p className="text-center py-8 text-xs text-slate-400">
                  Chưa có cảnh báo nào được ghi nhận cho thí sinh này.
                </p>
              ) : (
                selectedViolations.map((v, i) => (
                  <div
                    key={v._id || `${v.violation_time}_${i}`}
                    className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 space-y-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded font-black text-[10px] bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                            Lần {v.violation_count || i + 1}
                          </span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {getViolationLabel(v.violation_type)}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {new Date(v.violation_time).toLocaleString("vi-VN")}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${
                          v.review_status === "confirmed"
                            ? "bg-emerald-100 text-emerald-700"
                            : v.review_status === "false_positive"
                              ? "bg-slate-200 text-slate-700"
                              : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {v.review_status === "confirmed"
                          ? "Đã xác nhận"
                          : v.review_status === "false_positive"
                            ? "Nhận diện nhầm"
                            : "Chờ xem xét"}
                      </span>
                    </div>

                    <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                      {v.description || "Không có mô tả bổ sung."}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {(v.evidence_detail || v.has_evidence) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (v.evidence_detail) {
                              setSelectedEvidence({
                                candidateName: selectedStudentHistory.studentName,
                                snapshot: v.evidence_detail,
                                violationType: v.violation_type,
                                time: v.violation_time,
                                description:
                                  v.description ||
                                  `Cảnh báo lần ${v.violation_count || i + 1}`,
                              });
                              return;
                            }
                            if (selectedAttempt?.attempt_id && v._id) {
                              void (async () => {
                                try {
                                  const res = await fetch(
                                    `/api/instructor/rooms/${roomId}?evidenceAttemptId=${encodeURIComponent(
                                      selectedAttempt.attempt_id
                                    )}&violationId=${encodeURIComponent(v._id || "")}`,
                                    { cache: "no-store" }
                                  );
                                  const data = (await res.json()) as {
                                    success?: boolean;
                                    evidence_detail?: string;
                                  };
                                  if (data.success && data.evidence_detail) {
                                    setSelectedEvidence({
                                      candidateName:
                                        selectedStudentHistory.studentName,
                                      snapshot: data.evidence_detail,
                                      violationType: v.violation_type,
                                      time: v.violation_time,
                                      description:
                                        v.description ||
                                        `Cảnh báo lần ${v.violation_count || i + 1}`,
                                    });
                                  } else {
                                    setErrorMsg("Không tìm thấy ảnh bằng chứng cho vi phạm này.");
                                  }
                                } catch {
                                  setErrorMsg("Không thể tải ảnh bằng chứng vi phạm.");
                                }
                              })();
                            }
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-100 transition cursor-pointer shrink-0"
                        >
                          📷 Xem ảnh
                        </button>
                      )}
                      {v._id && selectedAttempt?.attempt_id && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={Boolean(reviewLoadingId)}
                            onClick={() =>
                              handleReviewViolation(
                                selectedAttempt.attempt_id,
                                v._id || "",
                                "confirmed"
                              )
                            }
                            className="rounded-lg border border-emerald-300 px-2.5 py-1.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                          >
                            {reviewLoadingId === `${v._id}_confirmed`
                              ? "Đang lưu..."
                              : "Xác nhận"}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(reviewLoadingId)}
                            onClick={() =>
                              handleReviewViolation(
                                selectedAttempt.attempt_id,
                                v._id || "",
                                "false_positive"
                              )
                            }
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-[10px] font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                          >
                            {reviewLoadingId === `${v._id}_false_positive`
                              ? "Đang lưu..."
                              : "Đánh dấu nhận diện nhầm"}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedStudentHistory(null)}
                className="px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer hover:opacity-90 transition"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
