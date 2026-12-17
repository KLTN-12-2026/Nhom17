"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

interface OrderDetail {
  id: string;
  order_code: string;
  roadmap_id: string;
  roadmap_title: string;
  cover_image: string;
  amount: number;
  payment_method: string;
  status: string;
  created_at: string;
  paid_at: string | null;
}

interface VietQrData {
  bank_id: string;
  account_no: string;
  account_name: string;
  transfer_content: string;
  amount: number;
  qr_url: string;
}

interface OrderCheckoutPayload {
  success: boolean;
  message?: string;
  error?: string;
  order?: OrderDetail;
  vietqr?: VietQrData | null;
  sepay_sync_enabled?: boolean;
  demo_payment_enabled?: boolean;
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

async function fetchOrderCheckout(orderId: string) {
  const response = await fetch(`/api/student/orders/${orderId}`, {
    cache: "no-store",
  });
  const data = (await response.json()) as OrderCheckoutPayload;
  if (!response.ok || !data.success || !data.order) {
    throw new Error(
      data.message || data.error || "Không thể tải thông tin đơn hàng.",
    );
  }
  return data;
}

export default function OrderCheckoutView({ orderId }: { orderId: string }) {
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [vietqr, setVietqr] = useState<VietQrData | null>(null);
  const [sepaySyncEnabled, setSepaySyncEnabled] = useState(false);
  const [demoPaymentEnabled, setDemoPaymentEnabled] = useState(false);
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  const [confirmingDemo, setConfirmingDemo] = useState(false);
  const [checkNote, setCheckNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetchOrderCheckout(orderId)
      .then((data) => {
        if (cancelled) return;
        setOrder(data.order || null);
        setVietqr(data.vietqr || null);
        setSepaySyncEnabled(Boolean(data.sepay_sync_enabled));
        setDemoPaymentEnabled(Boolean(data.demo_payment_enabled));
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Có lỗi xảy ra.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [orderId]);

  const orderStatus = order?.status;
  useEffect(() => {
    if (orderStatus !== "pending") return;
    const timer = window.setInterval(() => {
      fetchOrderCheckout(orderId)
        .then((data) => {
          if (!data.order) return;
          setOrder(data.order);
          setVietqr(data.vietqr || null);
          setSepaySyncEnabled(Boolean(data.sepay_sync_enabled));
          setDemoPaymentEnabled(Boolean(data.demo_payment_enabled));
          if (data.order.status === "completed") {
            window.dispatchEvent(new Event("pqp:notifications-updated"));
          }
        })
        .catch(() => {
          // Bỏ qua lỗi mạng tạm thời khi polling trạng thái đơn
        });
    }, 4000);

    return () => window.clearInterval(timer);
  }, [orderStatus, orderId]);

  const checkNow = async () => {
    setChecking(true);
    setCheckNote("");
    setError("");
    try {
      const updated = await fetchOrderCheckout(orderId);
      setOrder(updated.order || null);
      setVietqr(updated.vietqr || null);
      setSepaySyncEnabled(Boolean(updated.sepay_sync_enabled));
      setDemoPaymentEnabled(Boolean(updated.demo_payment_enabled));
      if (updated.order?.status === "completed") {
        window.dispatchEvent(new Event("pqp:notifications-updated"));
      }
      if (updated.order?.status === "pending") {
        setCheckNote(
          updated.sepay_sync_enabled
            ? "Chưa thấy giao dịch khớp trên SePay. Nếu bạn vừa chuyển khoản, hãy đợi vài giây rồi bấm kiểm tra lại."
            : "Vui lòng cấu hình SEPAY_API_TOKEN hoặc kiểm tra lại sau khi ngân hàng xác nhận.",
        );
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Có lỗi xảy ra.");
    } finally {
      setChecking(false);
    }
  };

  const handleDemoConfirm = async () => {
    setConfirmingDemo(true);
    setError("");
    setCheckNote("");
    try {
      const res = await fetch(`/api/student/orders/${orderId}/demo-confirm`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          data.message || "Không thể xác nhận thanh toán mô phỏng.",
        );
      }
      const updated = await fetchOrderCheckout(orderId);
      setOrder(updated.order || null);
      setVietqr(updated.vietqr || null);
      window.dispatchEvent(new Event("pqp:notifications-updated"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Có lỗi xảy ra.");
    } finally {
      setConfirmingDemo(false);
    }
  };

  const copyTransferContent = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Bỏ qua nếu trình duyệt chặn clipboard
    }
  };

  if (loading) {
    return (
      <p className="py-12 text-center text-sm text-slate-500">
        Đang tải thông tin thanh toán...
      </p>
    );
  }

  if (!order) {
    return (
      <p
        role="alert"
        className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
      >
        {error || "Không tìm thấy đơn hàng."}
      </p>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <p className="text-xs font-bold uppercase tracking-widest text-indigo-600">
          Thanh toán lộ trình
        </p>
        <h2 className="mt-2 text-2xl font-black text-slate-900 dark:text-white">
          {order.roadmap_title}
        </h2>
        <div className="mt-5 space-y-3 border-t border-slate-100 pt-4 text-sm dark:border-slate-800">
          <div className="flex justify-between">
            <span className="text-slate-500">Mã đơn</span>
            <strong className="font-mono text-slate-900 dark:text-white">
              {order.order_code}
            </strong>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Phương thức</span>
            <strong>
              {order.payment_method === "free"
                ? "Miễn phí"
                : order.payment_method === "vnpay"
                  ? "VNPay"
                  : "Chuyển khoản Ngân hàng (VietQR)"}
            </strong>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Tổng thanh toán</span>
            <strong className="text-xl text-indigo-600 dark:text-indigo-400">
              {formatMoney(order.amount)}
            </strong>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Trạng thái</span>
            <strong
              className={
                order.status === "completed"
                  ? "text-emerald-600"
                  : order.status === "pending"
                    ? "text-amber-600"
                    : "text-rose-600"
              }
            >
              {statusLabel[order.status] || order.status}
            </strong>
          </div>
        </div>
      </div>

      {order.status === "completed" ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span>
            Thanh toán thành công! Lộ trình học tập của bạn đã được mở khóa.
          </span>
          <Link
            className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            href={`/student/roadmaps/${order.roadmap_id}`}
          >
            Vào lộ trình học ngay →
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {vietqr ? (
            <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Quét mã VietQR để thanh toán
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Vui lòng chuyển khoản đúng số tiền và nội dung để hệ thống tự
                động mở khóa lộ trình.
              </p>
              <div className="mt-5 flex flex-col items-center gap-5 sm:flex-row sm:items-start">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={vietqr.qr_url}
                  alt={`Mã QR thanh toán ${order.order_code}`}
                  className="h-56 w-56 rounded-2xl border bg-white p-2 object-contain"
                />
                <div className="w-full flex-1 space-y-2.5 text-sm">
                  <div className="flex justify-between gap-4 border-b border-slate-100 pb-2 dark:border-slate-800">
                    <span className="text-slate-500">Ngân hàng</span>
                    <strong>{vietqr.bank_id}</strong>
                  </div>
                  <div className="flex justify-between gap-4 border-b border-slate-100 pb-2 dark:border-slate-800">
                    <span className="text-slate-500">Số tài khoản</span>
                    <strong>{vietqr.account_no}</strong>
                  </div>
                  {vietqr.account_name && (
                    <div className="flex justify-between gap-4 border-b border-slate-100 pb-2 dark:border-slate-800">
                      <span className="text-slate-500">Chủ tài khoản</span>
                      <strong>{vietqr.account_name}</strong>
                    </div>
                  )}
                  <div className="flex justify-between gap-4 border-b border-slate-100 pb-2 dark:border-slate-800">
                    <span className="text-slate-500">Số tiền</span>
                    <strong className="text-indigo-600">
                      {formatMoney(vietqr.amount)}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Nội dung CK</span>
                    <div className="flex items-center gap-2">
                      <strong className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs dark:bg-slate-800">
                        {vietqr.transfer_content}
                      </strong>
                      <button
                        type="button"
                        onClick={() =>
                          void copyTransferContent(vietqr.transfer_content)
                        }
                        className="rounded-lg border px-2.5 py-1 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        {copied ? "Đã chép" : "Chép"}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              <strong>Đơn hàng đang chờ thanh toán (Mã: {order.order_code}).</strong>
              <p className="mt-1.5 text-xs leading-relaxed">
                Hệ thống chưa cấu hình thông tin ngân hàng nhận tiền (
                <code>VIETQR_BANK_ID</code>, <code>VIETQR_ACCOUNT_NO</code>)
                trong <code>.env.local</code> nên chưa hiển thị được mã QR
                chuyển khoản tự động.
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {sepaySyncEnabled
                ? "Đang tự động đối soát giao dịch qua SePay mỗi 4 giây."
                : "Sau khi cấu hình VIETQR & SEPAY_API_TOKEN, trạng thái đơn sẽ tự động cập nhật."}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {demoPaymentEnabled && (
                <button
                  type="button"
                  onClick={() => void handleDemoConfirm()}
                  disabled={confirmingDemo}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {confirmingDemo
                    ? "Đang xác nhận..."
                    : "Xác nhận thanh toán thử (Local)"}
                </button>
              )}
              <button
                type="button"
                onClick={() => void checkNow()}
                disabled={checking}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {checking
                  ? "Đang kiểm tra..."
                  : "Tôi đã chuyển khoản — Kiểm tra ngay"}
              </button>
            </div>
          </div>

          {checkNote && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              {checkNote}
            </p>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-rose-600">
          {error}
        </p>
      )}
    </div>
  );
}
