"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

interface OrderItem {
  id: string;
  order_code: string;
  roadmap_id: string;
  roadmap_title: string;
  amount: number;
  payment_method: string;
  status: string;
  created_at: string;
  paid_at?: string | null;
}

const formatMoney = (amount: number) =>
  amount <= 0
    ? "Miễn phí"
    : `${new Intl.NumberFormat("vi-VN").format(amount)} ₫`;

const statusLabel: Record<string, string> = {
  pending: "Chờ thanh toán",
  completed: "Đã thanh toán",
  failed: "Thất bại",
  cancelled: "Đã hủy",
};

export default function StudentOrdersView() {
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/student/orders", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data.success) {
          throw new Error(
            data.message || data.error || "Không thể tải danh sách đơn hàng.",
          );
        }
        if (!cancelled) {
          setOrders(data.orders || []);
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(
            cause instanceof Error ? cause.message : "Không thể tải đơn hàng.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <p className="py-12 text-center text-sm text-slate-500">
        Đang tải danh sách đơn hàng...
      </p>
    );
  }

  if (error) {
    return (
      <p
        role="alert"
        className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
      >
        {error}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          Tổng cộng <strong>{orders.length}</strong> đơn hàng lộ trình học tập.
        </p>
        <Link
          href="/student/roadmaps"
          className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          ← Quay lại lộ trình
        </Link>
      </div>

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
          Bạn chưa có đơn hàng nào.{" "}
          <Link
            className="font-bold text-indigo-600 hover:underline"
            href="/student/roadmaps"
          >
            Khám phá lộ trình →
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <div
              key={order.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white">
                  {order.roadmap_title}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Mã đơn <span className="font-mono font-semibold">{order.order_code}</span> ·{" "}
                  {new Date(order.created_at).toLocaleString("vi-VN")}
                </p>
              </div>
              <div className="flex items-center gap-4">
                <div className="text-right">
                  <p className="font-black text-slate-900 dark:text-white">
                    {formatMoney(order.amount)}
                  </p>
                  <p
                    className={`text-xs font-bold ${
                      order.status === "completed"
                        ? "text-emerald-600"
                        : order.status === "pending"
                          ? "text-amber-600"
                          : "text-rose-600"
                    }`}
                  >
                    {statusLabel[order.status] || order.status}
                  </p>
                </div>
                {order.status === "pending" && (
                  <Link
                    href={`/student/orders/${order.id}`}
                    className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                  >
                    Thanh toán
                  </Link>
                )}
                {order.status === "completed" && (
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/student/orders/${order.id}`}
                      className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      Chi tiết
                    </Link>
                    <Link
                      href={`/student/roadmaps/${order.roadmap_id}`}
                      className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-300"
                    >
                      Vào học →
                    </Link>
                  </div>
                )}
                {(order.status === "failed" || order.status === "cancelled") && (
                  <Link
                    href={`/student/orders/${order.id}`}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    Xem đơn
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
