"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";

export interface UpcomingRoomWidgetItem {
  _id: string;
  room_code: string;
  exam_title: string;
  subject_name: string;
  start_time: string;
  end_time: string;
  status: string;
}

function formatCountdown(ms: number): string {
  if (ms <= 0) return "00:00:00";
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (days > 0) {
    return `${days} ngày ${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}

function formatVnTime(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
  });
}

export default function UpcomingRoomsWidget({
  rooms,
}: {
  rooms: UpcomingRoomWidgetItem[];
}) {
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    const updateNow = () => setNowMs(Date.now());
    const initTimer = window.setTimeout(updateNow, 0);
    const interval = window.setInterval(updateNow, 1000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
    };
  }, []);

  if (rooms.length === 0) return null;

  return (
    <section className="mb-8 rounded-3xl border border-indigo-200/80 bg-white p-5 sm:p-6 shadow-xs dark:border-indigo-900/50 dark:bg-slate-900">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            <span className="h-2 w-2 rounded-full bg-indigo-500 animate-pulse" />
            Lịch Thi Sắp Diễn Ra ({rooms.length})
          </span>
          <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-white">
            Ca thi bạn được mời hoặc thuộc lộ trình đang theo học
          </h3>
        </div>
        <Link
          href="/student/join-room"
          className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
        >
          Nhập mã phòng khác →
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {rooms.map((room) => {
          const startMs = room.start_time ? new Date(room.start_time).getTime() : 0;
          const endMs = room.end_time ? new Date(room.end_time).getTime() : 0;
          const isLive =
            room.status === "in_progress" ||
            (nowMs !== null && startMs > 0 && nowMs >= startMs && (endMs === 0 || nowMs < endMs));

          let countdownLabel = "";
          if (nowMs !== null) {
            if (isLive && endMs > nowMs) {
              countdownLabel = `Đang mở • Còn ${formatCountdown(endMs - nowMs)}`;
            } else if (!isLive && startMs > nowMs) {
              countdownLabel = `Bắt đầu sau ${formatCountdown(startMs - nowMs)}`;
            } else if (isLive) {
              countdownLabel = "Phòng đang mở";
            }
          }

          return (
            <div
              key={room._id}
              className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 transition hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-indigo-800"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-mono text-xs font-bold text-indigo-700 dark:text-indigo-300">
                    {room.room_code}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      isLive
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                        : "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                    }`}
                  >
                    {isLive ? "Đang diễn ra" : "Sắp diễn ra"}
                  </span>
                </div>

                <h4 className="mt-2 line-clamp-2 text-sm font-bold text-slate-900 dark:text-white">
                  {room.exam_title}
                </h4>
                {room.subject_name && (
                  <p className="mt-0.5 text-[11px] font-medium text-slate-500">
                    Môn: {room.subject_name}
                  </p>
                )}

                <div className="mt-2.5 space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <div>
                    Mở: <strong className="text-slate-700 dark:text-slate-200">{formatVnTime(room.start_time)}</strong>
                  </div>
                  <div>
                    Đóng: <strong className="text-slate-700 dark:text-slate-200">{formatVnTime(room.end_time)}</strong>
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                  {countdownLabel || "Đang đồng bộ giờ..."}
                </span>
                <Link
                  href={`/student/join-room?code=${encodeURIComponent(room.room_code)}`}
                  className="shrink-0 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                >
                  Vào phòng →
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

