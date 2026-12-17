"use client";

import { useEffect, useRef, useState, useCallback } from "react";

export type WebcamViolationType =
  | "no_face"
  | "multiple_faces"
  | "looking_away"
  | "prohibited_item";

export type FaceProctorStatus =
  | "initializing"
  | "ok"
  | "no_face"
  | "multiple_faces"
  | "looking_away"
  | "prohibited_item"
  | "camera_error";

export type ObjectDetectorStatus = "idle" | "loading" | "ready" | "error";

export interface DetectedProhibitedObject {
  className: string;
  label: string;
  score: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

const PROHIBITED_CONFIG: Record<string, { label: string; minScore: number }> = {
  "cell phone": { label: "điện thoại di động", minScore: 0.38 },
  book: { label: "sách / vở / tài liệu", minScore: 0.38 },
  laptop: { label: "máy tính xách tay (laptop)", minScore: 0.45 },
  remote: { label: "điện thoại / thiết bị cầm tay", minScore: 0.48 },
};

interface CocoSsdPrediction {
  bbox: [number, number, number, number];
  class: string;
  score: number;
}

interface CocoSsdModel {
  detect: (
    img: HTMLCanvasElement | HTMLVideoElement,
    maxNumBoxes?: number,
    minScore?: number
  ) => Promise<CocoSsdPrediction[]>;
}

const LOCAL_COCO_SSD_MODEL_URL = "/models/coco-ssd/model.json";
let cachedCocoSsdModelPromise: Promise<CocoSsdModel | null> | null = null;

function loadCocoSsdModel(): Promise<CocoSsdModel | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (cachedCocoSsdModelPromise) return cachedCocoSsdModelPromise;

  cachedCocoSsdModelPromise = (async () => {
    try {
      const [tf, cocoSsd] = await Promise.all([
        import("@tensorflow/tfjs"),
        import("@tensorflow-models/coco-ssd"),
      ]);

      // Chạy TFJS trên backend CPU để tránh tuyệt đối xung đột WebGL context/texture với MediaPipe FaceDetection
      // (đặc biệt trên điện thoại và GPU tích hợp — nguyên nhân gây nhiễu nhận diện 1 người thành 4-5 người)
      try {
        await tf.setBackend("cpu");
        await tf.ready();
      } catch {
        await tf.ready();
      }

      try {
        return (await cocoSsd.load({
          base: "lite_mobilenet_v2",
          modelUrl: LOCAL_COCO_SSD_MODEL_URL,
        })) as unknown as CocoSsdModel;
      } catch (localErr) {
        console.warn(
          "Không thể tải COCO-SSD cục bộ, chuyển sang tải mặc định:",
          localErr
        );
        return (await cocoSsd.load({
          base: "lite_mobilenet_v2",
        })) as unknown as CocoSsdModel;
      }
    } catch (err) {
      console.error("Không thể khởi tạo mô hình nhận diện vật phẩm cấm:", err);
      cachedCocoSsdModelPromise = null;
      return null;
    }
  })();

  return cachedCocoSsdModelPromise;
}

export type CameraIssue =
  | "no_device"
  | "permission_denied"
  | "busy"
  | "unsupported";

export interface DetectedFace {
  xCenter: number;
  yCenter: number;
  width: number;
  height: number;
}

export interface IWebcamProctorOptions {
  enabled?: boolean;
  demoVideoUrl?: string | null;
  onViolation?: (type: WebcamViolationType, description: string, snapshotBase64: string) => void;
}

interface MediaPipePoint {
  x: number;
  y: number;
}

interface MediaPipeBoundingBox {
  xCenter: number;
  yCenter: number;
  width: number;
  height: number;
}

interface MediaPipeDetection {
  boundingBox: MediaPipeBoundingBox;
  landmarks: MediaPipePoint[];
  score?: number[];
}

/**
 * Lọc nhiễu và gộp hộp khuôn mặt chồng lấn (IoU NMS) để 1 người không bị nhận diện nhầm thành 2-5 người
 */
function filterValidFaces(detections: MediaPipeDetection[]): MediaPipeDetection[] {
  if (!detections || detections.length === 0) return [];

  // 1. Lọc các khung quá nhỏ (nhiễu nền / phản chiếu trên màn hình điện thoại) hoặc tỷ lệ bất thường
  const plausible = detections.filter((d) => {
    const box = d.boundingBox;
    if (!box) return false;
    const { width, height, xCenter, yCenter } = box;
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width < 0.08 ||
      height < 0.08 ||
      width > 0.95 ||
      height > 0.95
    ) {
      return false;
    }
    if (xCenter < -0.05 || xCenter > 1.05 || yCenter < -0.05 || yCenter > 1.05) {
      return false;
    }
    const aspect = width / height;
    if (aspect < 0.4 || aspect > 2.2) return false;
    const conf = Array.isArray(d.score) && typeof d.score[0] === "number" ? d.score[0] : 1;
    return conf >= 0.65;
  });

  if (plausible.length <= 1) return plausible;

  // 2. Sắp xếp theo diện tích (hoặc độ tin cậy) giảm dần và áp dụng NMS loại bỏ hộp chồng lấn
  const sorted = [...plausible].sort((a, b) => {
    const areaA = a.boundingBox.width * a.boundingBox.height;
    const areaB = b.boundingBox.width * b.boundingBox.height;
    return areaB - areaA;
  });

  const largestArea = sorted[0].boundingBox.width * sorted[0].boundingBox.height;
  const kept: MediaPipeDetection[] = [];

  for (const cand of sorted) {
    const b1 = cand.boundingBox;
    const area1 = b1.width * b1.height;

    // Bỏ qua khuôn mặt ảo quá nhỏ (< 22% diện tích khuôn mặt chính, ví dụ ảnh trên màn hình điện thoại / tranh tường)
    if (area1 < largestArea * 0.22) continue;

    const x1Min = b1.xCenter - b1.width / 2;
    const y1Min = b1.yCenter - b1.height / 2;
    const x1Max = b1.xCenter + b1.width / 2;
    const y1Max = b1.yCenter + b1.height / 2;

    let isDuplicate = false;
    for (const prev of kept) {
      const b2 = prev.boundingBox;
      const x2Min = b2.xCenter - b2.width / 2;
      const y2Min = b2.yCenter - b2.height / 2;
      const x2Max = b2.xCenter + b2.width / 2;
      const y2Max = b2.yCenter + b2.height / 2;

      const interW = Math.max(0, Math.min(x1Max, x2Max) - Math.max(x1Min, x2Min));
      const interH = Math.max(0, Math.min(y1Max, y2Max) - Math.max(y1Min, y2Min));
      const interArea = interW * interH;
      const unionArea = area1 + b2.width * b2.height - interArea;
      const iou = unionArea > 0 ? interArea / unionArea : 0;

      const centerDist = Math.hypot(b1.xCenter - b2.xCenter, b1.yCenter - b2.yCenter);
      const minSize = Math.min(b1.width, b2.width, b1.height, b2.height);

      if (iou > 0.3 || centerDist < minSize * 0.55) {
        isDuplicate = true;
        break;
      }
    }

    if (!isDuplicate) {
      kept.push(cand);
    }
  }

  return kept;
}

interface MediaPipeResults {
  detections: MediaPipeDetection[];
}

type FaceDetectionInstance = {
  setOptions: (options: { model: string; minDetectionConfidence: number }) => void;
  onResults: (listener: (results: MediaPipeResults) => void) => void;
  send: (input: { image: HTMLVideoElement }) => Promise<void>;
  close?: () => void;
};

type FaceDetectionConstructor = new (config: {
  locateFile: (file: string) => string;
}) => FaceDetectionInstance;

/**
 * Tải script MediaPipe FaceDetection cục bộ từ /mediapipe/face_detection/
 */
function loadMediaPipeFaceDetectionScript(): Promise<FaceDetectionConstructor> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") {
      return reject(new Error("Môi trường không có window"));
    }

    const win = window as unknown as { FaceDetection?: FaceDetectionConstructor };
    if (win.FaceDetection) {
      return resolve(win.FaceDetection);
    }

    const scriptId = "mediapipe-face-detection-script";
    const existingScript = document.getElementById(scriptId) as HTMLScriptElement | null;

    if (existingScript) {
      existingScript.addEventListener("load", () => {
        if (win.FaceDetection) resolve(win.FaceDetection);
        else reject(new Error("FaceDetection không tìm thấy sau khi script tải"));
      });
      existingScript.addEventListener("error", () => reject(new Error("Lỗi tải script MediaPipe")));
      return;
    }

    const script = document.createElement("script");
    script.id = scriptId;
    script.src = "/mediapipe/face_detection/face_detection.js";
    script.async = true;
    script.onload = () => {
      if (win.FaceDetection) {
        resolve(win.FaceDetection);
      } else {
        reject(new Error("FaceDetection không tồn tại trên window"));
      }
    };
    script.onerror = (e) => reject(e);
    document.head.appendChild(script);
  });
}

/**
 * Kiểm tra xem khuôn mặt có đang nhìn lệch, quay đầu, nghiêng đầu hoặc cúi đầu không
 */
function checkIsLookingAway(detection: MediaPipeDetection): boolean {
  const box = detection.boundingBox;

  // 1. Nếu trọng tâm khuôn mặt lệch ra ngoài vùng trung tâm camera
  if (box.xCenter < 0.22 || box.xCenter > 0.78 || box.yCenter < 0.12 || box.yCenter > 0.88) {
    return true;
  }

  const lm = detection.landmarks;
  if (!lm || lm.length < 3) return false;

  const rightEye = lm[0];
  const leftEye = lm[1];
  const nose = lm[2];

  // Khoảng cách 2 mắt
  const eyeDist = Math.hypot(rightEye.x - leftEye.x, rightEye.y - leftEye.y);
  if (eyeDist < 0.03) return false; // Quá nhỏ/quá xa

  // 2. Góc nghiêng đầu sang vai (Head Roll / Tilt)
  const eyeDeltaY = Math.abs(rightEye.y - leftEye.y);
  const eyeDeltaX = Math.abs(rightEye.x - leftEye.x) || 0.0001;
  const rollAngleDeg = Math.atan2(eyeDeltaY, eyeDeltaX) * (180 / Math.PI);
  // Nếu nghiêng đầu rõ rệt quá 22 độ (tránh bắt nhầm khi cử động cổ tự nhiên)
  if (rollAngleDeg > 22) {
    return true;
  }

  // 3. Góc quay mặt sang trái/phải (Head Yaw)
  // Đo độ lệch ngang của mũi so với trung điểm 2 mắt
  const midEyeX = (rightEye.x + leftEye.x) / 2;
  const noseOffsetRatio = Math.abs(nose.x - midEyeX) / eyeDist;
  // Nhìn thẳng: noseOffsetRatio < 0.14. Khi quay mặt rõ rệt > 25 độ: noseOffsetRatio > 0.25
  if (noseOffsetRatio > 0.25) {
    return true;
  }

  // 4. Tỉ lệ khoảng cách ngang từ mũi tới từng mắt
  const dxR = Math.abs(nose.x - rightEye.x);
  const dxL = Math.abs(nose.x - leftEye.x);
  const yawRatio = Math.min(dxR, dxL) / (Math.max(dxR, dxL) || 0.0001);
  // Nhìn thẳng: yawRatio ~ 0.7 - 1.0. Khi quay mặt nhìn lệch hẳn: yawRatio < 0.32
  if (yawRatio < 0.32) {
    return true;
  }

  // 5. Cúi đầu xuống xem tài liệu/điện thoại hoặc ngửa lên (Head Pitch)
  if (lm.length >= 4) {
    const mouth = lm[3];
    const eyeCenterY = (rightEye.y + leftEye.y) / 2;
    const noseEyeDistY = nose.y - eyeCenterY;
    const mouthNoseDistY = mouth.y - nose.y;
    const pitchRatio = noseEyeDistY / (mouthNoseDistY || 0.0001);

    // Cúi gằm mặt xuống bàn hoặc ngửa cổ
    if (pitchRatio > 2.2 || pitchRatio < 0.35) {
      return true;
    }
  }

  return false;
}

export function useWebcamProctor({
  enabled = true,
  demoVideoUrl = null,
  onViolation,
}: IWebcamProctorOptions) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [stream, setStream] = useState<MediaStream | null>(null);
  const [faceStatus, setFaceStatus] = useState<FaceProctorStatus>("initializing");
  const [detectedFaces, setDetectedFaces] = useState<DetectedFace[]>([]);
  const [detectedObjects, setDetectedObjects] = useState<DetectedProhibitedObject[]>([]);
  const [objectDetectorStatus, setObjectDetectorStatus] =
    useState<ObjectDetectorStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cameraIssue, setCameraIssue] = useState<CameraIssue | null>(null);

  // Lưu trữ số lần liên tiếp quan sát thấy hành vi bất thường (mỗi chu kỳ ~500ms)
  const abnormalCountsRef = useRef<{ [key: string]: number }>({
    no_face: 0,
    multiple_faces: 0,
    looking_away: 0,
  });

  const lastViolationTimeRef = useRef<number>(0);
  const prohibitedAlertUntilRef = useRef<number>(0);
  const isEnabledRef = useRef<boolean>(enabled);
  const onViolationRef = useRef(onViolation);

  useEffect(() => {
    isEnabledRef.current = enabled;
  }, [enabled]);

  useEffect(() => {
    onViolationRef.current = onViolation;
  }, [onViolation]);

  // Chụp ảnh bằng chứng (kèm khung đỏ nếu có vật phẩm cấm)
  const captureSnapshot = useCallback(
    (highlightObjects?: DetectedProhibitedObject[]): string => {
      if (!videoRef.current) return "";
      try {
        const video = videoRef.current;
        const canvas = document.createElement("canvas");
        canvas.width = 320;
        canvas.height = 240;
        const ctx = canvas.getContext("2d");
        if (!ctx) return "";

        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        if (highlightObjects && highlightObjects.length > 0) {
          ctx.lineWidth = 2;
          ctx.font = "bold 10px sans-serif";
          for (const obj of highlightObjects) {
            const x = obj.x * canvas.width;
            const y = obj.y * canvas.height;
            const w = obj.width * canvas.width;
            const h = obj.height * canvas.height;
            ctx.strokeStyle = "#ef4444";
            ctx.strokeRect(x, y, w, h);
            const tag = `${obj.label.toUpperCase()} ${Math.round(obj.score * 100)}%`;
            const textW = ctx.measureText(tag).width + 8;
            const tagY = Math.max(0, y - 16);
            ctx.fillStyle = "rgba(239, 68, 68, 0.9)";
            ctx.fillRect(x, tagY, textW, 16);
            ctx.fillStyle = "#ffffff";
            ctx.fillText(tag, x + 4, tagY + 12);
          }
        }

        ctx.fillStyle = "rgba(0, 0, 0, 0.7)";
        ctx.fillRect(0, canvas.height - 24, canvas.width, 24);
        ctx.fillStyle = "#ef4444";
        ctx.font = "bold 11px sans-serif";
        ctx.fillText(
          `VIOLATION EVIDENCE - ${new Date().toLocaleTimeString("vi-VN")}`,
          10,
          canvas.height - 8
        );

        return canvas.toDataURL("image/jpeg", 0.7);
      } catch (e) {
        console.warn("Lỗi chụp ảnh bằng chứng:", e);
        return "";
      }
    },
    []
  );

  // Ngắt kết nối camera và giải phóng tài nguyên phần cứng
  const stopCamera = useCallback(() => {
    setStream((prevStream) => {
      if (prevStream) {
        prevStream.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch { }
        });
      }
      return null;
    });
    setCameraIssue(null);
    setErrorMessage(null);
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setDetectedFaces([]);
    setDetectedObjects([]);
    setObjectDetectorStatus("idle");
    setFaceStatus("initializing");
  }, []);

  // 1. Khởi động Camera người dùng khi enabled === true, giải phóng khi tắt hoặc unmount
  useEffect(() => {
    if (!enabled) return;

    if (demoVideoUrl) {
      const video = videoRef.current;
      if (video) {
        video.srcObject = null;
        video.src = demoVideoUrl;
        video.load();
        video.play().catch(() => {
          setErrorMessage("Không thể phát video mẫu đã chọn.");
          setFaceStatus("camera_error");
        });
      }
      return () => {
        if (video && video.src === demoVideoUrl) {
          video.pause();
          video.removeAttribute("src");
          video.load();
        }
      };
    }

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      let isCancelled = false;
      Promise.resolve().then(() => {
        if (isCancelled) return;
        setCameraIssue("unsupported");
        setErrorMessage("Trình duyệt này không hỗ trợ truy cập camera.");
        setFaceStatus("camera_error");
      });
      return () => {
        isCancelled = true;
      };
    }

    let activeStream: MediaStream | null = null;
    let isCancelled = false;
    const currentVideoEl = videoRef.current;

    async function startCamera() {
      try {
        setCameraIssue(null);
        setErrorMessage(null);
        const mediaStream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 640 },
            height: { ideal: 480 },
            facingMode: "user",
          },
          audio: false,
        });

        if (isCancelled) {
          mediaStream.getTracks().forEach((t) => t.stop());
          return;
        }

        activeStream = mediaStream;
        setStream(mediaStream);
        if (videoRef.current) {
          videoRef.current.srcObject = mediaStream;
          videoRef.current.play().catch(() => { });
        }
      } catch (err) {
        console.error("Không thể mở Webcam:", err);
        setFaceStatus("camera_error");
        const errorName =
          err instanceof DOMException
            ? err.name
            : typeof err === "object" && err !== null && "name" in err
              ? String(err.name)
              : "";
        if (["NotFoundError", "DevicesNotFoundError"].includes(errorName)) {
          setCameraIssue("no_device");
          setErrorMessage("Không tìm thấy thiết bị camera/webcam.");
        } else if (
          ["NotAllowedError", "PermissionDeniedError", "SecurityError"].includes(
            errorName
          )
        ) {
          setCameraIssue("permission_denied");
          setErrorMessage(
            "Quyền truy cập camera đã bị trình duyệt hoặc hệ điều hành từ chối."
          );
        } else if (
          ["NotReadableError", "TrackStartError", "AbortError"].includes(
            errorName
          )
        ) {
          setCameraIssue("busy");
          setErrorMessage(
            "Camera đang bận hoặc bị ứng dụng khác chiếm dụng. Hãy đóng ứng dụng đó rồi thử lại."
          );
        } else {
          setCameraIssue("unsupported");
          setErrorMessage(
            "Không thể khởi tạo camera trên thiết bị hoặc trình duyệt này."
          );
        }
      }
    }

    startCamera();

    return () => {
      isCancelled = true;
      if (activeStream) {
        activeStream.getTracks().forEach((track) => track.stop());
      }
      if (currentVideoEl) {
        currentVideoEl.srcObject = null;
      }
    };
  }, [enabled, demoVideoUrl]);

  // 2. Khởi tạo MediaPipe Face Detection và chạy vòng lặp kiểm tra
  useEffect(() => {
    if ((!stream && !demoVideoUrl) || !enabled) return;

    let isCancelled = false;
    let timer: NodeJS.Timeout | null = null;
    let detectorInstance: FaceDetectionInstance | null = null;

    async function setupAndRun() {
      try {
        const FaceDetectorClass = await loadMediaPipeFaceDetectionScript();
        if (isCancelled) return;

        detectorInstance = new FaceDetectorClass({
          locateFile: (file: string) => `/mediapipe/face_detection/${file}`,
        });

        detectorInstance.setOptions({
          model: "short",
          minDetectionConfidence: 0.68,
        });

        // Xử lý kết quả trả về từ MediaPipe
        detectorInstance.onResults((results: MediaPipeResults) => {
          if (isCancelled) return;

          const detections = filterValidFaces(results.detections || []);

          // Cập nhật tọa độ hộp khuôn mặt để hiển thị overlay
          const boxes: DetectedFace[] = detections.map((d) => ({
            xCenter: d.boundingBox.xCenter,
            yCenter: d.boundingBox.yCenter,
            width: d.boundingBox.width,
            height: d.boundingBox.height,
          }));
          setDetectedFaces(boxes);

          let currentStatus: FaceProctorStatus = "ok";
          let violationToTrigger: WebcamViolationType | null = null;
          let violationDesc = "";

          // TRƯỜNG HỢP 1: Không có mặt nào (Rời khỏi ghế / che camera)
          if (detections.length === 0) {
            abnormalCountsRef.current.no_face += 1;
            abnormalCountsRef.current.multiple_faces = 0;
            abnormalCountsRef.current.looking_away = 0;

            if (abnormalCountsRef.current.no_face >= 2) {
              currentStatus = "no_face";
            }
            // Duy trì >= 5 chu kỳ (~2.5 giây)
            if (abnormalCountsRef.current.no_face >= 5) {
              violationToTrigger = "no_face";
              violationDesc = "Không phát hiện thấy thí sinh trước camera thi (đã quá 2.5 giây).";
            }
          }
          // TRƯỜNG HỢP 2: Phát hiện >= 2 khuôn mặt (Có người khác vào)
          else if (detections.length >= 2) {
            abnormalCountsRef.current.multiple_faces += 1;
            abnormalCountsRef.current.no_face = 0;
            abnormalCountsRef.current.looking_away = 0;

            if (abnormalCountsRef.current.multiple_faces >= 2) {
              currentStatus = "multiple_faces";
            }
            // Duy trì >= 3 chu kỳ (~2.5 giây)
            if (abnormalCountsRef.current.multiple_faces >= 5) {
              violationToTrigger = "multiple_faces";
              violationDesc = `Phát hiện có ${detections.length} người xuất hiện trong khung hình thi.`;
            }
          }
          // TRƯỜNG HỢP 3: Có 1 khuôn mặt -> kiểm tra nhìn lệch hướng
          else {
            const singleFace = detections[0];
            const isLookingAway = checkIsLookingAway(singleFace);

            if (isLookingAway) {
              abnormalCountsRef.current.looking_away += 1;
              abnormalCountsRef.current.no_face = 0;
              abnormalCountsRef.current.multiple_faces = 0;

              // Sau 2 chu kỳ (~900ms) đổi khung viền sang màu cam cảnh báo nhẹ trên camera
              if (abnormalCountsRef.current.looking_away >= 2) {
                currentStatus = "looking_away";
              }
              // Phải duy trì nhìn lệch liên tục >= 8 chu kỳ (~3.8 - 4 giây) mới hú còi báo động và tính vi phạm
              if (abnormalCountsRef.current.looking_away >= 8) {
                violationToTrigger = "looking_away";
                violationDesc = "Phát hiện thí sinh nhìn lệch / quay nghiêng mặt ra ngoài màn hình thi (kéo dài quá 3.8 giây).";
              }
            } else {
              // Trạng thái bình thường hợp lệ
              currentStatus = "ok";
              abnormalCountsRef.current.no_face = 0;
              abnormalCountsRef.current.multiple_faces = 0;
              abnormalCountsRef.current.looking_away = 0;
            }
          }

          setFaceStatus(
            Date.now() < prohibitedAlertUntilRef.current
              ? "prohibited_item"
              : currentStatus
          );

          // Kích hoạt vi phạm khi enabled === true và vượt ngưỡng thời gian
          if (isEnabledRef.current && violationToTrigger && onViolationRef.current) {
            const now = Date.now();
            if (now - lastViolationTimeRef.current >= 3500) {
              lastViolationTimeRef.current = now;
              const snapshot = captureSnapshot();
              onViolationRef.current(violationToTrigger, violationDesc, snapshot);
              abnormalCountsRef.current[violationToTrigger] = 0;
            }
          }
        });

        // Vòng lặp gửi frame hình ảnh vào MediaPipe mỗi 450ms
        const loop = async () => {
          if (isCancelled) return;
          const video = videoRef.current;

          // Tự động gán lại luồng camera nếu phần tử video bị re-mount (chuyển màn hình)
          if (video && demoVideoUrl && video.src !== demoVideoUrl) {
            video.srcObject = null;
            video.src = demoVideoUrl;
            video.load();
            video.play().catch(() => {});
          } else if (video && stream && video.srcObject !== stream) {
            video.src = "";
            video.srcObject = stream;
            video.play().catch(() => { });
          }

          if (
            video &&
            video.readyState >= 2 &&
            video.videoWidth > 0 &&
            video.videoHeight > 0 &&
            !video.paused &&
            detectorInstance
          ) {
            try {
              await detectorInstance.send({ image: video });
            } catch (frameErr) {
              console.warn("Lỗi frame MediaPipe:", frameErr);
            }
          }
          timer = setTimeout(loop, 450);
        };

        setFaceStatus("ok");
        loop();
      } catch (err) {
        console.error("Lỗi khởi tạo MediaPipe Face Detection:", err);
        // Fallback: nếu trình duyệt không hỗ trợ WebAssembly thì giữ ok để không chặn thi
        setFaceStatus("ok");
      }
    }

    setupAndRun();

    return () => {
      isCancelled = true;
      if (timer) clearTimeout(timer);
      if (detectorInstance && detectorInstance.close) {
        try {
          detectorInstance.close();
        } catch { }
      }
    };
  }, [stream, enabled, demoVideoUrl, captureSnapshot]);

  // 3. Nhận diện vật phẩm cấm (điện thoại, sách/vở, laptop) chạy song song với FaceDetection qua offscreen canvas
  useEffect(() => {
    if ((!stream && !demoVideoUrl) || !enabled) return;

    let isCancelled = false;
    let timer: NodeJS.Timeout | null = null;
    let consecutiveHits = 0;
    let lastObjectViolationAt = 0;

    const MAX_DETECT_DIM = 320;
    const offscreenCanvas = document.createElement("canvas");
    offscreenCanvas.width = 320;
    offscreenCanvas.height = 240;
    const offscreenCtx = offscreenCanvas.getContext("2d", {
      willReadFrequently: true,
    });

    async function setupAndRunObjectDetection() {
      setObjectDetectorStatus("loading");
      const model = await loadCocoSsdModel();
      if (isCancelled) return;
      if (!model) {
        setObjectDetectorStatus("error");
        return;
      }
      setObjectDetectorStatus("ready");

      const tick = async () => {
        if (isCancelled) return;
        const video = videoRef.current;

        if (
          video &&
          offscreenCtx &&
          video.readyState >= 2 &&
          video.videoWidth > 0 &&
          video.videoHeight > 0 &&
          !video.paused &&
          isEnabledRef.current
        ) {
          try {
            // Giữ nguyên tỷ lệ khung hình thật của camera (hỗ trợ cả camera dọc trên điện thoại)
            const scale = MAX_DETECT_DIM / Math.max(video.videoWidth, video.videoHeight);
            const targetW = Math.max(120, Math.round(video.videoWidth * scale));
            const targetH = Math.max(120, Math.round(video.videoHeight * scale));
            if (offscreenCanvas.width !== targetW || offscreenCanvas.height !== targetH) {
              offscreenCanvas.width = targetW;
              offscreenCanvas.height = targetH;
            }

            offscreenCtx.drawImage(video, 0, 0, targetW, targetH);
            const predictions = await model.detect(offscreenCanvas, 10, 0.35);

            const prohibitedItems: DetectedProhibitedObject[] = predictions
              .filter((p) => {
                const cfg = PROHIBITED_CONFIG[p.class];
                return Boolean(cfg && p.score >= cfg.minScore);
              })
              .sort((a, b) => b.score - a.score)
              .map((p) => {
                const [bx, by, bw, bh] = p.bbox;
                return {
                  className: p.class,
                  label: PROHIBITED_CONFIG[p.class].label,
                  score: p.score,
                  x: Math.max(0, Math.min(1, bx / targetW)),
                  y: Math.max(0, Math.min(1, by / targetH)),
                  width: Math.max(0, Math.min(1, bw / targetW)),
                  height: Math.max(0, Math.min(1, bh / targetH)),
                };
              });

            if (!isCancelled) {
              setDetectedObjects(prohibitedItems);
            }

            const topMatch = prohibitedItems[0];
            if (topMatch) {
              consecutiveHits += 1;
              if (consecutiveHits >= 2) {
                prohibitedAlertUntilRef.current = Date.now() + 3000;
                setFaceStatus("prohibited_item");
                const now = Date.now();
                if (
                  now - lastObjectViolationAt >= 12000 &&
                  onViolationRef.current
                ) {
                  lastObjectViolationAt = now;
                  consecutiveHits = 0;
                  const snapshot = captureSnapshot(prohibitedItems);
                  onViolationRef.current(
                    "prohibited_item",
                    `Phát hiện vật phẩm cấm trong khung hình (${topMatch.label}, độ tin cậy ${Math.round(topMatch.score * 100)}%).`,
                    snapshot
                  );
                }
              }
            } else {
              consecutiveHits = 0;
            }
          } catch (detectErr) {
            console.warn("Lỗi frame nhận diện vật phẩm cấm:", detectErr);
          }
        }

        timer = setTimeout(tick, 1200);
      };

      tick();
    }

    setupAndRunObjectDetection();

    return () => {
      isCancelled = true;
      if (timer) clearTimeout(timer);
      setDetectedObjects([]);
    };
  }, [stream, enabled, demoVideoUrl, captureSnapshot]);

  return {
    videoRef,
    canvasRef,
    stream,
    faceStatus,
    detectedFaces,
    detectedObjects,
    objectDetectorStatus,
    errorMessage,
    cameraIssue,
    hasCamera: !!stream || Boolean(demoVideoUrl),
    hasPhysicalCamera: !!stream,
    isDemoSource: Boolean(demoVideoUrl),
    captureSnapshot,
    stopCamera,
    simulateStatus: (status: FaceProctorStatus, desc?: string) => {
      setFaceStatus(status);
      if (status !== "ok" && status !== "camera_error" && status !== "initializing") {
        const snap = captureSnapshot();
        if (onViolationRef.current) {
          onViolationRef.current(status, desc || `Giả lập vi phạm: ${status}`, snap);
        }
      }
    },
  };
}
