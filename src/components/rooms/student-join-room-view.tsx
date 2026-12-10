"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

interface WaitingRoomData {
  _id: string;
  room_code: string;
  status: "waiting" | "in_progress" | "finished";
  start_time: string;
  end_time: string;
  camera_required?: boolean;
  demo_mode?: boolean;
  teacher_id?: { name: string } | null;
  exam_id?: {
    _id: string;
    title: string;
    duration_minutes: number;
    total_questions: number;
    max_score: number;
    pass_score: number;
    subject_id?: { subject_name: string } | null;
  } | null;
  candidates_count?: number;
  online_count?: number;
}

interface StudentJoinRoomViewProps {
  initialRoomCode?: string;
  initialRoomId?: string;
  currentUserName?: string | null;
}

interface RoomPreflightData {
  _id: string;
  room_code: string;
  status: "waiting" | "in_progress";
  camera_required: boolean;
  demo_mode: boolean;
}

type CameraPreflightStatus =
  | "camera"
  | "demo"
  | "no_device"
  | "permission_denied"
  | "busy"
  | "unsupported"
  | "skipped";

export default function StudentJoinRoomView({
  initialRoomCode = "",
  initialRoomId = "",
  currentUserName = "",
}: StudentJoinRoomViewProps) {
  const router = useRouter();
  const [roomCode, setRoomCode] = useState(initialRoomCode.toUpperCase());
  const [joining, setJoining] = useState(
    Boolean(initialRoomCode.trim() && !initialRoomId)
  );
  const [errorMsg, setErrorMsg] = useState("");
  const [activeRoomId, setActiveRoomId] = useState<string>(initialRoomId);
  const [waitingRoom, setWaitingRoom] = useState<WaitingRoomData | null>(null);
  const [preflightRoom, setPreflightRoom] = useState<RoomPreflightData | null>(
    null
  );
  const [cameraStatus, setCameraStatus] =
    useState<CameraPreflightStatus | null>(null);
  const [cameraError, setCameraError] = useState("");
  const [cameraChecking, setCameraChecking] = useState(false);
  const [skipCameraCheck, setSkipCameraCheck] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [sampleVideoUrl, setSampleVideoUrl] = useState<string | null>(null);
  const [sampleVideoName, setSampleVideoName] = useState("");
  const preflightVideoRef = useRef<HTMLVideoElement | null>(null);

  const joinByCode = useCallback(
    async (codeToJoin: string) => {
      const normalized = codeToJoin.trim().toUpperCase();
      if (!normalized) {
        setErrorMsg("Vui lòng nhập mã phòng thi do giảng viên cung cấp.");
        return;
      }

      setJoining(true);
      setErrorMsg("");
      try {
        const res = await fetch("/api/student/rooms/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            room_code: normalized,
            action: "preflight",
          }),
        });
        const data = await res.json();

        if (!res.ok || !data.success) {
          setErrorMsg(
            data.message || "Không thể tham gia phòng thi. Vui lòng kiểm tra mã phòng."
          );
          return;
        }

        if (data.already_submitted) {
          router.push(`/student/exam/${data.room_id}`);
          return;
        }

        setPreflightRoom(data.room as RoomPreflightData);
        setCameraStatus(null);
        setCameraError("");
        setSkipCameraCheck(false);
      } catch {
        setErrorMsg("Không thể kiểm tra phòng thi. Vui lòng thử lại.");
      } finally {
        setJoining(false);
      }
    },
    [router]
  );

  const stopCameraPreview = useCallback(() => {
    setCameraStream((currentStream) => {
      currentStream?.getTracks().forEach((track) => track.stop());
      return null;
    });
    const video = preflightVideoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
      video.removeAttribute("src");
      video.load();
    }
  }, []);

  const handleCameraCheck = async () => {
    stopCameraPreview();
    if (sampleVideoUrl) {
      URL.revokeObjectURL(sampleVideoUrl);
      setSampleVideoUrl(null);
      setSampleVideoName("");
    }
    setCameraStatus(null);
    setCameraError("");
    setSkipCameraCheck(false);
    setCameraChecking(true);
    let pendingStream: MediaStream | null = null;

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new DOMException("Camera API không được hỗ trợ", "NotSupportedError");
      }
      pendingStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      const video = preflightVideoRef.current;
      if (!video) {
        throw new Error("Không tìm thấy khung xem trước camera.");
      }
      video.srcObject = pendingStream;
      await video.play();
      setCameraStream(pendingStream);
      pendingStream = null;
      setCameraStatus("camera");
    } catch (error) {
      pendingStream?.getTracks().forEach((track) => track.stop());
      const errorName =
        error instanceof DOMException
          ? error.name
          : typeof error === "object" && error !== null && "name" in error
            ? String(error.name)
            : "";
      if (["NotFoundError", "DevicesNotFoundError"].includes(errorName)) {
        setCameraStatus("no_device");
        setCameraError("Không tìm thấy webcam hoặc thiết bị camera.");
      } else if (
        ["NotAllowedError", "PermissionDeniedError", "SecurityError"].includes(
          errorName
        )
      ) {
        setCameraStatus("permission_denied");
        setCameraError(
          "Quyền truy cập camera bị trình duyệt hoặc hệ điều hành từ chối."
        );
      } else if (
        ["NotReadableError", "TrackStartError", "AbortError"].includes(errorName)
      ) {
        setCameraStatus("busy");
        setCameraError(
          "Camera đang bận hoặc bị ứng dụng khác chiếm dụng. Hãy đóng ứng dụng đó rồi thử lại."
        );
      } else {
        setCameraStatus("unsupported");
        setCameraError("Không thể khởi tạo camera trên thiết bị hoặc trình duyệt này.");
      }
    } finally {
      setCameraChecking(false);
    }
  };

  const handleSampleVideoChange = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("video/")) {
      setCameraError("Vui lòng chọn một tệp video mẫu hợp lệ.");
      return;
    }
    stopCameraPreview();
    setCameraStatus(null);
    setCameraError("");
    setSkipCameraCheck(false);
    setSampleVideoName(file.name);
    setSampleVideoUrl(URL.createObjectURL(file));
  };

  useEffect(() => {
    if (!sampleVideoUrl) return;
    const video = preflightVideoRef.current;
    if (!video) return;
    let cancelled = false;
    video.srcObject = null;
    video.src = sampleVideoUrl;
    video.load();
    video.play().then(
      () => {
        if (!cancelled) setCameraStatus("demo");
      },
      () => {
        if (!cancelled) {
          setCameraStatus(null);
          setCameraError("Không thể phát video mẫu đã chọn.");
        }
      }
    );
    return () => {
      cancelled = true;
      if (video.src === sampleVideoUrl) {
        video.pause();
        video.removeAttribute("src");
        video.load();
      }
    };
  }, [sampleVideoUrl]);

  useEffect(
    () => () => {
      cameraStream?.getTracks().forEach((track) => track.stop());
    },
    [cameraStream]
  );

  useEffect(
    () => () => {
      if (sampleVideoUrl) URL.revokeObjectURL(sampleVideoUrl);
    },
    [sampleVideoUrl]
  );

  const enterRoomAfterPreflight = async () => {
    if (!preflightRoom || joining) return;

    const acceptedStatus =
      cameraStatus === "camera"
        ? "camera"
        : preflightRoom.camera_required === false &&
            preflightRoom.demo_mode &&
            cameraStatus === "demo"
          ? "demo"
          : preflightRoom.camera_required === false && skipCameraCheck
            ? "skipped"
            : null;

    if (!acceptedStatus) {
      setErrorMsg(
        preflightRoom.camera_required
          ? "Phòng thi yêu cầu kiểm tra webcam thật trước khi vào."
          : "Hãy kiểm tra camera, chọn video Demo hoặc xác nhận tiếp tục không có camera."
      );
      return;
    }

    setJoining(true);
    setErrorMsg("");
    try {
      const res = await fetch("/api/student/rooms/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          room_code: preflightRoom.room_code,
          action: "join",
          camera_status: acceptedStatus,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.message || "Không thể vào phòng thi.");
        return;
      }

      stopCameraPreview();
      setSampleVideoUrl(null);
      setPreflightRoom(null);
      if (data.already_submitted) {
        router.push(`/student/exam/${data.room_id}`);
        return;
      }
      if (data.room_status === "in_progress") {
        router.push(`/student/exam/${data.room_id}`);
        return;
      }
      setActiveRoomId(data.room_id);
      setWaitingRoom(data.room || null);
    } catch {
      setErrorMsg("Không thể kết nối đến máy chủ. Vui lòng thử lại.");
    } finally {
      setJoining(false);
    }
  };

  // URL room_code chỉ nạp chính sách phòng; chưa ghi danh thí sinh.
  useEffect(() => {
    const code = initialRoomCode.trim().toUpperCase();
    if (!code || initialRoomId) return;
    const timer = window.setTimeout(() => {
      void joinByCode(code);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialRoomCode, initialRoomId, joinByCode]);

  // Đồng bộ trạng thái phòng chờ mỗi 2 giây
  useEffect(() => {
    if (!activeRoomId) return;

    let cancelled = false;

    const pollStatus = async () => {
      try {
        const res = await fetch(`/api/student/rooms/${activeRoomId}/status`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (cancelled) return;

        if (!res.ok || !data.success) {
          setErrorMsg(data.message || "Phòng thi không còn khả dụng.");
          setActiveRoomId("");
          setWaitingRoom(null);
          return;
        }

        const r: WaitingRoomData = data.room;
        setWaitingRoom(r);

        if (r.status === "in_progress") {
          router.push(`/student/exam/${r._id}`);
          return;
        }

        if (r.status === "finished") {
          if (data.my_attempt) {
            router.push(`/student/exam/${r._id}`);
          } else {
            setErrorMsg("Ca thi này đã kết thúc.");
            setActiveRoomId("");
            setWaitingRoom(null);
          }
        }
      } catch {
        // Bỏ qua lỗi mạng tạm thời giữa các lần poll
      }
    };

    pollStatus();
    const interval = setInterval(pollStatus, 2000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [activeRoomId, router]);

  // Gửi tín hiệu ngắt kết nối khi đóng tab tại phòng chờ
  useEffect(() => {
    if (!activeRoomId) return;

    const handlePageHide = () => {
      try {
        const blob = new Blob([JSON.stringify({ action: "disconnect" })], {
          type: "application/json",
        });
        navigator.sendBeacon(`/api/student/rooms/${activeRoomId}/status`, blob);
      } catch {
        // Ignore beacon errors
      }
    };

    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, [activeRoomId]);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    joinByCode(roomCode);
  };

  // GIAO DIỆN PHÒNG CHỜ TRỰC TUYẾN (WAITING LOBBY)
  if (activeRoomId && waitingRoom) {
    const exam = waitingRoom.exam_id;
    const totalCandidates = waitingRoom.candidates_count ?? 1;
    const onlineCandidates = waitingRoom.online_count ?? totalCandidates;

    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950 text-white p-6 sm:p-8 shadow-xl border border-slate-800 relative overflow-hidden">
          <div className="absolute -right-16 -top-16 w-64 h-64 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

          <div className="relative z-10 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {waitingRoom.demo_mode && (
                <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-black bg-amber-500/20 text-amber-200 border border-amber-400/40">
                  DEMO • Phòng thi mô phỏng
                </span>
              )}
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-400/30">
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                Phòng Chờ Trực Tuyến • Đã Kết Nối
              </span>

              <span className="px-3 py-1 rounded-lg bg-white/10 font-mono text-xs font-bold tracking-widest text-white">
                MÃ PHÒNG: {waitingRoom.room_code}
              </span>
            </div>

            <div>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight">
                {exam?.title || "Đề thi trực tuyến"}
              </h2>
              <p className="mt-1.5 text-xs sm:text-sm text-slate-300">
                {exam?.subject_id?.subject_name || "Chuyên đề chung"} • Giảng viên:{" "}
                <strong className="text-white">
                  {waitingRoom.teacher_id?.name || "Giảng viên"}
                </strong>
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3 pt-2">
              <div className="rounded-2xl bg-white/10 border border-white/10 p-3.5 text-center">
                <span className="block text-[11px] text-slate-300">Thời lượng</span>
                <strong className="text-lg sm:text-xl font-black text-white">
                  {exam?.duration_minutes || 45} phút
                </strong>
              </div>
              <div className="rounded-2xl bg-white/10 border border-white/10 p-3.5 text-center">
                <span className="block text-[11px] text-slate-300">Số câu hỏi</span>
                <strong className="text-lg sm:text-xl font-black text-white">
                  {exam?.total_questions || 0} câu
                </strong>
              </div>
              <div className="rounded-2xl bg-white/10 border border-white/10 p-3.5 text-center">
                <span className="block text-[11px] text-slate-300">Thang điểm</span>
                <strong className="text-lg sm:text-xl font-black text-emerald-300">
                  {exam?.max_score || 10} điểm
                </strong>
              </div>
            </div>

            <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/25 p-4 flex items-center gap-3">
              <div className="w-8 h-8 rounded-full border-2 border-emerald-300 border-t-transparent animate-spin shrink-0" />
              <div className="text-xs sm:text-sm">
                <p className="font-bold text-emerald-200">
                  Xin chào {currentUserName || "bạn"}, hệ thống đang chờ Giảng viên phát lệnh bắt đầu!
                </p>
                <p className="text-emerald-100/80 text-xs mt-0.5">
                  Vui lòng giữ nguyên cửa sổ này. Thời gian làm bài được tính đồng bộ theo giờ máy chủ từ lúc Giảng viên phát đề.
                </p>
              </div>
              <p className="text-[11px] text-slate-300">
                Camera: {waitingRoom.camera_required === false ? "không bắt buộc" : "bắt buộc"}
                {waitingRoom.demo_mode ? " • Chế độ Demo" : ""}
              </p>
            </div>
          </div>
        </div>

        {/* Trạng thái phòng chờ (bảo mật danh tính các thí sinh khác) */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-black text-sm border border-emerald-200/60 dark:border-emerald-800/60">
                {onlineCandidates}
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {onlineCandidates} thí sinh đang trực tuyến trong phòng chờ
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tổng số thí sinh đã ghi danh ca thi: {totalCandidates}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveRoomId("");
                setWaitingRoom(null);
              }}
              className="text-xs font-semibold text-slate-500 hover:text-rose-600 transition cursor-pointer"
            >
              Đổi mã phòng khác
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (preflightRoom) {
    const canEnterRoom =
      cameraStatus === "camera" ||
      (preflightRoom.camera_required === false &&
        preflightRoom.demo_mode &&
        cameraStatus === "demo") ||
      (preflightRoom.camera_required === false && skipCameraCheck);

    return (
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Kiểm tra trước khi vào phòng
              </p>
              <h2 className="mt-1 text-xl font-black text-slate-900 dark:text-white">
                Phòng {preflightRoom.room_code}
              </h2>
            </div>
            {preflightRoom.demo_mode && (
              <span className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-black text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                DEMO
              </span>
            )}
          </div>

          <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {preflightRoom.camera_required
              ? "Phòng này yêu cầu kiểm tra và kết nối webcam thật thành công trước khi ghi danh vào phòng."
              : "Phòng này không bắt buộc webcam thật. Bạn có thể kiểm tra camera, dùng video mẫu ở chế độ Demo hoặc xác nhận tiếp tục không có camera."}
          </p>

          <div className="mt-5 grid gap-5 md:grid-cols-2">
            <div className="space-y-3">
              <div className="relative aspect-video overflow-hidden rounded-2xl bg-slate-950">
                <video
                  ref={preflightVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="h-full w-full object-cover"
                />
                {!cameraStream && !sampleVideoUrl && (
                  <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-400">
                    Chưa kiểm tra nguồn hình
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handleCameraCheck()}
                disabled={cameraChecking || joining}
                className="w-full rounded-xl bg-slate-900 px-4 py-3 text-xs font-bold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-slate-700"
              >
                {cameraChecking
                  ? "Đang kiểm tra camera..."
                  : "Kiểm tra webcam"}
              </button>
            </div>

            <div className="space-y-3">
              <div
                role="status"
                className={`rounded-xl border p-3 text-xs ${
                  cameraStatus === "camera" || cameraStatus === "demo"
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                    : cameraError
                      ? "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
                      : "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {cameraStatus === "camera" && "Đã kết nối webcam thật."}
                {cameraStatus === "demo" &&
                  `Đã phát video mẫu Demo: ${sampleVideoName}`}
                {cameraStatus === "no_device" &&
                  "Không tìm thấy thiết bị camera/webcam."}
                {cameraStatus === "permission_denied" &&
                  "Quyền camera bị trình duyệt hoặc hệ điều hành từ chối."}
                {cameraStatus === "busy" &&
                  "Camera đang bận hoặc bị ứng dụng khác chiếm dụng."}
                {cameraStatus === "unsupported" &&
                  "Thiết bị hoặc trình duyệt không hỗ trợ truy cập camera."}
                {cameraStatus === "skipped" &&
                  "Đã chọn tiếp tục không có camera theo chính sách phòng."}
                {!cameraStatus &&
                  (cameraError || "Hãy kiểm tra webcam để tiếp tục.")}
              </div>

              {preflightRoom.demo_mode && (
                <label className="block rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                  Dùng video mẫu trên thiết bị (chỉ dành cho Demo)
                  <input
                    type="file"
                    accept="video/*"
                    onChange={handleSampleVideoChange}
                    className="mt-2 block w-full text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-amber-700 file:px-3 file:py-2 file:font-bold file:text-white"
                  />
                  <span className="mt-2 block font-normal text-[11px] leading-relaxed">
                    Video chỉ phát cục bộ và không được tải lên máy chủ.
                  </span>
                </label>
              )}

              {preflightRoom.camera_required === false && (
                <label className="flex items-start gap-2 rounded-xl border border-slate-200 p-3 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={skipCameraCheck}
                    onChange={(event) =>
                      setSkipCameraCheck(event.target.checked)
                    }
                    className="mt-0.5 accent-emerald-600"
                  />
                  <span>
                    Tiếp tục không có camera/video theo cấu hình không bắt buộc của phòng.
                  </span>
                </label>
              )}
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
            >
              {errorMsg}
            </div>
          )}

          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={joining}
              onClick={() => {
                stopCameraPreview();
                setSampleVideoUrl(null);
                setPreflightRoom(null);
                setCameraStatus(null);
                setCameraError("");
              }}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Đổi mã phòng
            </button>
            <button
              type="button"
              disabled={!canEnterRoom || joining}
              onClick={() => void enterRoomAfterPreflight()}
              className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {joining ? "Đang ghi danh..." : "Xác nhận kiểm tra & vào phòng"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // GIAO DIỆN NHẬP MÃ PHÒNG THI
  return (
    <div className="max-w-xl mx-auto">
      <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-6 sm:p-8 shadow-sm">
        <div className="text-center mb-6">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-3 border border-emerald-200/60 dark:border-emerald-800/60">
            <svg
              className="w-7 h-7"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.75"
                d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
              />
            </svg>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
            Tham Gia Phòng Thi Trực Tuyến
          </h2>
          <p className="mt-1.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Nhập mã phòng (Room Code) do giảng viên cung cấp để vào phòng chờ đồng bộ hoặc bắt đầu làm bài thi ngay.
          </p>
        </div>

        <form onSubmit={handleFormSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2">
              Mã phòng thi (Room Code)
            </label>
            <input
              type="text"
              value={roomCode}
              onChange={(e) => {
                setRoomCode(e.target.value.toUpperCase());
                if (errorMsg) setErrorMsg("");
              }}
              placeholder="Ví dụ: PQP839"
              maxLength={20}
              required
              className="h-13 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 px-4 text-center font-mono text-lg font-black tracking-widest uppercase text-slate-900 dark:text-white outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:tracking-normal placeholder:normal-case"
            />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs sm:text-sm text-rose-700 dark:text-rose-300"
            >
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={joining}
            className="h-12 w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-md shadow-emerald-600/20 transition cursor-pointer disabled:opacity-60"
          >
            {joining
              ? "Đang tải chính sách phòng..."
              : "Kiểm tra phòng & thiết bị trước khi vào →"}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-start gap-2">
            <span className="text-emerald-600 font-bold">✓</span>
            <span>Tự động lưu đáp án mỗi khi bạn chọn để tránh mất bài khi rớt mạng.</span>
          </div>
          <div className="flex items-start gap-2">
            <span className="text-emerald-600 font-bold">✓</span>
            <span>Mỗi học viên chỉ được nộp bài 1 lần duy nhất cho mỗi ca thi.</span>
          </div>
        </div>

        <div className="mt-5 text-center">
          <Link
            href="/student"
            className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white transition"
          >
            ← Quay về Góc học tập
          </Link>
        </div>
      </div>
    </div>
  );
}
