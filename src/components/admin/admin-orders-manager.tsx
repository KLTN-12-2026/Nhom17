"use client";

import React, { useMemo, useState } from "react";
import * as XLSX from "xlsx";
import type {
  AdminOrderItem,
  AdminOrdersPayload,
} from "@/lib/admin-orders";

type PeriodMode = "day" | "week" | "month" | "quarter";
type StatusFilter = "all" | "completed" | "pending" | "failed" | "cancelled";

interface RevenueBucket {
  key: string;
  label: string;
  fullLabel: string;
  revenue: number;
  count: number;
}

interface RoadmapRevenueStat {
  roadmap_id: string;
  roadmap_title: string;
  revenue: number;
  completedCount: number;
  pendingCount: number;
  totalOrders: number;
  sharePct: number;
}

const PAGE_SIZE = 12;

const STATUS_META: Record<
  AdminOrderItem["status"],
  { label: string; badgeClass: string; dotClass: string }
> = {
  completed: {
    label: "Thành công",
    badgeClass:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800",
    dotClass: "bg-emerald-500",
  },
  pending: {
    label: "Đang chờ",
    badgeClass:
      "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
    dotClass: "bg-amber-500",
  },
  failed: {
    label: "Thất bại",
    badgeClass:
      "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800",
    dotClass: "bg-rose-500",
  },
  cancelled: {
    label: "Đã hủy",
    badgeClass:
      "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    dotClass: "bg-slate-400",
  },
};

const METHOD_LABEL: Record<AdminOrderItem["payment_method"], string> = {
  banking: "Chuyển khoản / VietQR",
  vnpay: "VNPay",
  momo: "MoMo",
  free: "Miễn phí",
};

const PERIOD_LABEL: Record<PeriodMode, string> = {
  day: "Theo ngày (14 ngày)",
  week: "Theo tuần (8 tuần)",
  month: "Theo tháng (12 tháng)",
  quarter: "Theo quý (8 quý)",
};

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)} ₫`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function getLocalDayKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function getMondayStart(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

function buildRevenueBuckets(
  orders: AdminOrderItem[],
  mode: PeriodMode,
  anchorDateStr: string,
): RevenueBucket[] {
  const anchor = anchorDateStr
    ? new Date(`${anchorDateStr}T12:00:00`)
    : new Date();
  const safeAnchor = Number.isNaN(anchor.getTime()) ? new Date() : anchor;

  const buckets: RevenueBucket[] = [];
  const bucketMap = new Map<string, RevenueBucket>();

  if (mode === "day") {
    for (let i = 13; i >= 0; i--) {
      const d = new Date(
        safeAnchor.getFullYear(),
        safeAnchor.getMonth(),
        safeAnchor.getDate() - i,
      );
      const key = getLocalDayKey(d);
      const bucket: RevenueBucket = {
        key,
        label: `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`,
        fullLabel: `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`,
        revenue: 0,
        count: 0,
      };
      buckets.push(bucket);
      bucketMap.set(key, bucket);
    }
  } else if (mode === "week") {
    const currentMonday = getMondayStart(safeAnchor);
    for (let i = 7; i >= 0; i--) {
      const start = new Date(
        currentMonday.getFullYear(),
        currentMonday.getMonth(),
        currentMonday.getDate() - i * 7,
      );
      const end = new Date(
        start.getFullYear(),
        start.getMonth(),
        start.getDate() + 6,
      );
      const key = getLocalDayKey(start);
      const bucket: RevenueBucket = {
        key,
        label: `${pad2(start.getDate())}/${pad2(start.getMonth() + 1)}`,
        fullLabel: `${pad2(start.getDate())}/${pad2(start.getMonth() + 1)} - ${pad2(end.getDate())}/${pad2(end.getMonth() + 1)}/${end.getFullYear()}`,
        revenue: 0,
        count: 0,
      };
      buckets.push(bucket);
      bucketMap.set(key, bucket);
    }
  } else if (mode === "month") {
    for (let i = 11; i >= 0; i--) {
      const d = new Date(
        safeAnchor.getFullYear(),
        safeAnchor.getMonth() - i,
        1,
      );
      const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
      const bucket: RevenueBucket = {
        key,
        label: `T${pad2(d.getMonth() + 1)}/${String(d.getFullYear()).slice(-2)}`,
        fullLabel: `Tháng ${pad2(d.getMonth() + 1)}/${d.getFullYear()}`,
        revenue: 0,
        count: 0,
      };
      buckets.push(bucket);
      bucketMap.set(key, bucket);
    }
  } else {
    const anchorQuarter = Math.floor(safeAnchor.getMonth() / 3);
    const totalQuarters = safeAnchor.getFullYear() * 4 + anchorQuarter;
    for (let i = 7; i >= 0; i--) {
      const qIndex = totalQuarters - i;
      const year = Math.floor(qIndex / 4);
      const quarter = (qIndex % 4) + 1;
      const key = `${year}-Q${quarter}`;
      const bucket: RevenueBucket = {
        key,
        label: `Q${quarter}/${String(year).slice(-2)}`,
        fullLabel: `Quý ${quarter} năm ${year}`,
        revenue: 0,
        count: 0,
      };
      buckets.push(bucket);
      bucketMap.set(key, bucket);
    }
  }

  for (const order of orders) {
    if (order.status !== "completed") continue;
    const d = new Date(order.paid_at || order.created_at);
    if (Number.isNaN(d.getTime())) continue;

    let key = "";
    if (mode === "day") {
      key = getLocalDayKey(d);
    } else if (mode === "week") {
      key = getLocalDayKey(getMondayStart(d));
    } else if (mode === "month") {
      key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
    } else {
      const q = Math.floor(d.getMonth() / 3) + 1;
      key = `${d.getFullYear()}-Q${q}`;
    }

    const target = bucketMap.get(key);
    if (target) {
      target.revenue += order.amount;
      target.count += 1;
    }
  }

  return buckets;
}

export default function AdminOrdersManager({
  initialData,
}: {
  initialData: AdminOrdersPayload;
}) {
  const [data, setData] = useState<AdminOrdersPayload>(initialData);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [roadmapFilter, setRoadmapFilter] = useState("all");
  const [teacherFilter, setTeacherFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [periodMode, setPeriodMode] = useState<PeriodMode>("day");
  const [page, setPage] = useState(1);

  const [refreshing, setRefreshing] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [confirmActivateOrder, setConfirmActivateOrder] =
    useState<AdminOrderItem | null>(null);
  const [confirmFailOrder, setConfirmFailOrder] =
    useState<AdminOrderItem | null>(null);

  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualUserId, setManualUserId] = useState(
    initialData.students[0]?.id || "",
  );
  const [manualRoadmapId, setManualRoadmapId] = useState(
    initialData.roadmaps[0]?.id || "",
  );
  const [manualAmount, setManualAmount] = useState(
    String(initialData.roadmaps[0]?.price ?? 0),
  );
  const [manualOrderCode, setManualOrderCode] = useState("");
  const [submittingManual, setSubmittingManual] = useState(false);

  const refreshData = async () => {
    setRefreshing(true);
    setError("");
    try {
      const response = await fetch("/api/admin/orders", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || "Không thể làm mới dữ liệu.");
      }
      setData({
        orders: payload.orders || [],
        students: payload.students || [],
        roadmaps: payload.roadmaps || [],
        teachers: payload.teachers || [],
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Có lỗi xảy ra.");
    } finally {
      setRefreshing(false);
    }
  };

  // Phạm vi đơn hàng theo lộ trình & khoảng thời gian (áp dụng chung cho KPI, biểu đồ và báo cáo)
  const scopedOrders = useMemo(() => {
    const fromTime = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toTime = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;

    return data.orders.filter((order) => {
      if (roadmapFilter !== "all" && order.roadmap_id !== roadmapFilter) {
        return false;
      }
      if (teacherFilter !== "all" && order.teacher_id !== teacherFilter) {
        return false;
      }
      const orderTime = new Date(order.paid_at || order.created_at).getTime();
      if (fromTime !== null && orderTime < fromTime) return false;
      if (toTime !== null && orderTime > toTime) return false;
      return true;
    });
  }, [data.orders, roadmapFilter, teacherFilter, dateFrom, dateTo]);

  // Danh sách hiển thị trong bảng (lọc thêm theo trạng thái & từ khóa tìm kiếm)
  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedOrders.filter((order) => {
      if (statusFilter !== "all" && order.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        order.order_code.toLowerCase().includes(q) ||
        order.student_name.toLowerCase().includes(q) ||
        order.student_email.toLowerCase().includes(q) ||
        order.roadmap_title.toLowerCase().includes(q)
      );
    });
  }, [scopedOrders, statusFilter, search]);

  const kpis = useMemo(() => {
    let totalRevenue = 0;
    let completedCount = 0;
    let pendingCount = 0;
    let pendingAmount = 0;
    let failedCount = 0;

    for (const order of scopedOrders) {
      if (order.status === "completed") {
        totalRevenue += order.amount;
        completedCount += 1;
      } else if (order.status === "pending") {
        pendingCount += 1;
        pendingAmount += order.amount;
      } else {
        failedCount += 1;
      }
    }

    const totalCount = scopedOrders.length;
    const successRate =
      totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

    return {
      totalRevenue,
      completedCount,
      pendingCount,
      pendingAmount,
      failedCount,
      totalCount,
      successRate,
    };
  }, [scopedOrders]);

  const periodBuckets = useMemo(
    () => buildRevenueBuckets(scopedOrders, periodMode, dateTo),
    [scopedOrders, periodMode, dateTo],
  );

  const maxBucketRevenue = useMemo(
    () => Math.max(1, ...periodBuckets.map((b) => b.revenue)),
    [periodBuckets],
  );

  const periodTotalRevenue = useMemo(
    () => periodBuckets.reduce((sum, b) => sum + b.revenue, 0),
    [periodBuckets],
  );

  const roadmapStats = useMemo<RoadmapRevenueStat[]>(() => {
    const map = new Map<string, RoadmapRevenueStat>();

    for (const order of scopedOrders) {
      let item = map.get(order.roadmap_id);
      if (!item) {
        item = {
          roadmap_id: order.roadmap_id,
          roadmap_title: order.roadmap_title,
          revenue: 0,
          completedCount: 0,
          pendingCount: 0,
          totalOrders: 0,
          sharePct: 0,
        };
        map.set(order.roadmap_id, item);
      }
      item.totalOrders += 1;
      if (order.status === "completed") {
        item.revenue += order.amount;
        item.completedCount += 1;
      } else if (order.status === "pending") {
        item.pendingCount += 1;
      }
    }

    const list = Array.from(map.values()).sort(
      (a, b) => b.revenue - a.revenue || b.totalOrders - a.totalOrders,
    );

    const totalRev = kpis.totalRevenue;
    for (const row of list) {
      row.sharePct = totalRev > 0 ? Math.round((row.revenue / totalRev) * 100) : 0;
    }

    return list;
  }, [scopedOrders, kpis.totalRevenue]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedOrders = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredOrders.slice(start, start + PAGE_SIZE);
  }, [filteredOrders, currentPage]);

  const handleOrderAction = async (
    order: AdminOrderItem,
    action: "activate" | "mark_failed",
  ) => {
    setBusyOrderId(order.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const payload = await response.json();
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || "Không thể cập nhật đơn hàng.");
      }
      setNotice(payload.message || "Cập nhật giao dịch thành công.");
      setConfirmActivateOrder(null);
      setConfirmFailOrder(null);
      await refreshData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Có lỗi xảy ra.");
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleCreateManualOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualUserId || !manualRoadmapId) {
      setError("Vui lòng chọn đầy đủ học viên và lộ trình.");
      return;
    }
    setSubmittingManual(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: manualUserId,
          roadmap_id: manualRoadmapId,
          amount: Number(manualAmount || 0),
          order_code: manualOrderCode.trim() || undefined,
        }),
      });
      const payload = await response.json();
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || "Không thể tạo đơn kích hoạt thủ công.");
      }
      setNotice(payload.message || "Đã kích hoạt lộ trình cho học viên.");
      setManualModalOpen(false);
      setManualOrderCode("");
      await refreshData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Có lỗi xảy ra.");
    } finally {
      setSubmittingManual(false);
    }
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    const summaryRows = [
      { "Chỉ tiêu": "Tổng doanh thu thành công (VND)", "Giá trị": kpis.totalRevenue },
      { "Chỉ tiêu": "Tổng số đơn hàng", "Giá trị": kpis.totalCount },
      { "Chỉ tiêu": "Đơn thành công", "Giá trị": kpis.completedCount },
      { "Chỉ tiêu": "Đơn đang chờ", "Giá trị": kpis.pendingCount },
      { "Chỉ tiêu": "Giá trị đơn đang chờ (VND)", "Giá trị": kpis.pendingAmount },
      { "Chỉ tiêu": "Đơn thất bại / đã hủy", "Giá trị": kpis.failedCount },
      { "Chỉ tiêu": "Kỳ thống kê biểu đồ", "Giá trị": PERIOD_LABEL[periodMode] },
    ];
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    XLSX.utils.book_append_sheet(wb, wsSummary, "TongQuan");

    const periodRows = periodBuckets.map((b, idx) => ({
      STT: idx + 1,
      "Kỳ": b.fullLabel,
      "Số đơn thành công": b.count,
      "Doanh thu (VND)": b.revenue,
    }));
    const wsPeriod = XLSX.utils.json_to_sheet(periodRows);
    XLSX.utils.book_append_sheet(wb, wsPeriod, "DoanhThuTheoKy");

    const roadmapRows = roadmapStats.map((r, idx) => ({
      STT: idx + 1,
      "Lộ trình học": r.roadmap_title,
      "Đơn thành công": r.completedCount,
      "Đơn đang chờ": r.pendingCount,
      "Doanh thu (VND)": r.revenue,
      "Tỷ trọng (%)": r.sharePct,
    }));
    const wsRoadmap = XLSX.utils.json_to_sheet(roadmapRows);
    XLSX.utils.book_append_sheet(wb, wsRoadmap, "DoanhThuTheoLoTrinh");

    const orderRows = filteredOrders.map((o, idx) => ({
      STT: idx + 1,
      "Mã đơn hàng": o.order_code,
      "Học viên": o.student_name,
      Email: o.student_email,
      "Lộ trình học": o.roadmap_title,
      "Giảng viên": o.teacher_name,
      "Phương thức": METHOD_LABEL[o.payment_method] || o.payment_method,
      "Số tiền (VND)": o.amount,
      "Trạng thái": STATUS_META[o.status]?.label || o.status,
      "Quyền học": o.has_access ? "Đã mở khóa" : "Chưa mở khóa",
      "Thời gian tạo": formatDateTime(o.created_at),
      "Thời gian thanh toán": formatDateTime(o.paid_at),
    }));
    const wsOrders = XLSX.utils.json_to_sheet(orderRows);
    XLSX.utils.book_append_sheet(wb, wsOrders, "ChiTietGiaoDich");

    const dateTag = getLocalDayKey(new Date());
    XLSX.writeFile(wb, `BaoCaoTaiChinh_${dateTag}.xlsx`);
  };

  const handleExportPdf = () => {
    const exportedAt = new Date().toLocaleString("vi-VN");
    const scopeLabel = [
      teacherFilter === "all"
        ? "Tất cả giảng viên"
        : `GV: ${data.teachers.find((t) => t.id === teacherFilter)?.name || "Giảng viên đã chọn"}`,
      roadmapFilter === "all"
        ? "Tất cả lộ trình"
        : data.roadmaps.find((r) => r.id === roadmapFilter)?.title || "Lộ trình đã chọn",
      dateFrom || dateTo
        ? `Từ ${dateFrom || "..."} đến ${dateTo || "..."}`
        : "Toàn bộ thời gian",
      statusFilter === "all" ? "Mọi trạng thái" : STATUS_META[statusFilter].label,
    ].join(" · ");

    const periodRowsHtml = periodBuckets
      .map(
        (b) => `
          <tr>
            <td>${escapeHtml(b.fullLabel)}</td>
            <td style="text-align:center;">${b.count}</td>
            <td style="text-align:right;font-weight:600;">${escapeHtml(formatVnd(b.revenue))}</td>
          </tr>`,
      )
      .join("");

    const roadmapRowsHtml =
      roadmapStats.length > 0
        ? roadmapStats
            .map(
              (r, idx) => `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td>${escapeHtml(r.roadmap_title)}</td>
            <td style="text-align:center;">${r.completedCount}</td>
            <td style="text-align:center;">${r.sharePct}%</td>
            <td style="text-align:right;font-weight:600;">${escapeHtml(formatVnd(r.revenue))}</td>
          </tr>`,
            )
            .join("")
        : `<tr><td colspan="5" style="text-align:center;color:#64748b;">Chưa có dữ liệu doanh thu theo lộ trình.</td></tr>`;

    const orderRowsHtml =
      filteredOrders.length > 0
        ? filteredOrders
            .map(
              (o, idx) => `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td style="font-family:monospace;font-weight:600;">${escapeHtml(o.order_code)}</td>
            <td>${escapeHtml(o.student_name)}<br/><span style="color:#64748b;font-size:10px;">${escapeHtml(o.student_email)}</span></td>
            <td>${escapeHtml(o.roadmap_title)}</td>
            <td style="text-align:right;font-weight:600;">${escapeHtml(formatVnd(o.amount))}</td>
            <td>${escapeHtml(formatDateTime(o.paid_at || o.created_at))}</td>
            <td>${escapeHtml(STATUS_META[o.status]?.label || o.status)}</td>
          </tr>`,
            )
            .join("")
        : `<tr><td colspan="7" style="text-align:center;color:#64748b;">Không có giao dịch nào khớp bộ lọc.</td></tr>`;

    const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Báo Cáo Tài Chính & Giao Dịch Lộ Trình</title>
  <style>
    @page { size: A4; margin: 14mm; }
    body { font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; font-size: 11.5px; line-height: 1.45; margin: 0; }
    .header { border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-end; }
    .title { font-size: 18px; font-weight: 800; margin: 0; text-transform: uppercase; }
    .sub { color: #475569; font-size: 11px; margin-top: 3px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 16px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
    .kpi-label { font-size: 10px; color: #475569; text-transform: uppercase; font-weight: 700; }
    .kpi-value { font-size: 14px; font-weight: 800; margin-top: 2px; }
    h2 { font-size: 13px; font-weight: 800; margin: 16px 0 6px; text-transform: uppercase; color: #1e293b; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 700; font-size: 10.5px; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    .footer { margin-top: 16px; font-size: 10px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 8px; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="title">Báo Cáo Tài Chính & Giao Dịch Lộ Trình</h1>
      <div class="sub">Phạm vi: ${escapeHtml(scopeLabel)}</div>
    </div>
    <div style="text-align:right;font-size:10.5px;color:#475569;">
      <div>Ngày xuất: <strong>${escapeHtml(exportedAt)}</strong></div>
      <div>Hệ thống AI-Quizz</div>
    </div>
  </div>

  <div class="kpis">
    <div class="kpi"><div class="kpi-label">Tổng doanh thu</div><div class="kpi-value">${escapeHtml(formatVnd(kpis.totalRevenue))}</div></div>
    <div class="kpi"><div class="kpi-label">Đơn thành công</div><div class="kpi-value">${kpis.completedCount} đơn (${kpis.successRate}%)</div></div>
    <div class="kpi"><div class="kpi-label">Đang chờ xử lý</div><div class="kpi-value">${kpis.pendingCount} đơn</div></div>
    <div class="kpi"><div class="kpi-label">Thất bại / Đã hủy</div><div class="kpi-value">${kpis.failedCount} đơn</div></div>
  </div>

  <div class="grid2">
    <div>
      <h2>Doanh thu ${escapeHtml(PERIOD_LABEL[periodMode].toLowerCase())}</h2>
      <table>
        <thead><tr><th>Kỳ</th><th style="text-align:center;">Số đơn</th><th style="text-align:right;">Doanh thu</th></tr></thead>
        <tbody>${periodRowsHtml}</tbody>
      </table>
    </div>
    <div>
      <h2>Doanh thu theo từng lộ trình</h2>
      <table>
        <thead><tr><th style="text-align:center;">#</th><th>Lộ trình</th><th style="text-align:center;">Đơn</th><th style="text-align:center;">Tỷ trọng</th><th style="text-align:right;">Doanh thu</th></tr></thead>
        <tbody>${roadmapRowsHtml}</tbody>
      </table>
    </div>
  </div>

  <h2>Chi tiết danh sách giao dịch (${filteredOrders.length} giao dịch)</h2>
  <table>
    <thead>
      <tr>
        <th style="text-align:center;">#</th>
        <th>Mã đơn</th>
        <th>Học viên</th>
        <th>Lộ trình</th>
        <th style="text-align:right;">Số tiền</th>
        <th>Thời gian</th>
        <th>Trạng thái</th>
      </tr>
    </thead>
    <tbody>${orderRowsHtml}</tbody>
  </table>

  <div class="footer">
    Ghi chú kiểm toán: Lịch sử giao dịch tiền tệ được lưu trữ bất biến trong cơ sở dữ liệu, không cho phép xóa vật lý.
  </div>
</body>
</html>`;

    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.setAttribute("aria-hidden", "true");
    document.body.appendChild(iframe);

    const cleanup = () => {
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    };

    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        cleanup();
      }
    };
    iframe.srcdoc = html;
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Banner quy tắc bảo toàn dữ liệu tài chính */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200/80 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">
            ✓
          </span>
          <span>
            <strong>Nguyên tắc toàn vẹn tài chính:</strong> Lịch sử giao dịch tiền tệ được bảo toàn vĩnh viễn trong CSDL, không thể xóa khỏi hệ thống.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshData()}
            disabled={refreshing}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {refreshing ? "Đang đồng bộ..." : "↻ Làm mới"}
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="rounded-xl bg-emerald-600 px-3 py-1.5 font-semibold text-white transition hover:bg-emerald-700"
          >
            Xuất Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="rounded-xl bg-rose-600 px-3 py-1.5 font-semibold text-white transition hover:bg-rose-700"
          >
            Xuất PDF
          </button>
          <button
            type="button"
            onClick={() => setManualModalOpen(true)}
            className="rounded-xl bg-indigo-600 px-3.5 py-1.5 font-semibold text-white shadow-xs transition hover:bg-indigo-700"
          >
            + Kích hoạt chuyển khoản trực tiếp
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          {notice}
        </div>
      )}

      {/* 4 Thẻ KPI Doanh thu & Giao dịch */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Tổng doanh thu thực thu
          </p>
          <p className="mt-2 text-2xl font-black tracking-tight text-emerald-600 dark:text-emerald-400">
            {formatVnd(kpis.totalRevenue)}
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Từ {kpis.completedCount} đơn đã thanh toán thành công
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Tổng số giao dịch
          </p>
          <p className="mt-2 text-2xl font-black tracking-tight text-slate-900 dark:text-white">
            {kpis.totalCount.toLocaleString("vi-VN")} đơn
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Tỉ lệ thành công: <strong className="text-indigo-600 dark:text-indigo-400">{kpis.successRate}%</strong>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Đang chờ đối soát
          </p>
          <p className="mt-2 text-2xl font-black tracking-tight text-amber-600 dark:text-amber-400">
            {kpis.pendingCount} đơn
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Giá trị chờ: <strong>{formatVnd(kpis.pendingAmount)}</strong>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Thất bại / Đã hủy
          </p>
          <p className="mt-2 text-2xl font-black tracking-tight text-rose-600 dark:text-rose-400">
            {kpis.failedCount} đơn
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Có thể kích hoạt lại nếu học viên đã chuyển khoản
          </p>
        </div>
      </div>

      {/* Bộ lọc phạm vi chung + Biểu đồ thống kê doanh thu */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Biểu đồ doanh thu theo Ngày / Tuần / Tháng / Quý */}
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Biểu Đồ Doanh Thu {PERIOD_LABEL[periodMode]}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Tổng doanh thu trong biểu đồ:{" "}
                <strong className="text-emerald-600 dark:text-emerald-400">
                  {formatVnd(periodTotalRevenue)}
                </strong>
              </p>
            </div>

            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800">
              {(
                [
                  { id: "day", label: "Ngày" },
                  { id: "week", label: "Tuần" },
                  { id: "month", label: "Tháng" },
                  { id: "quarter", label: "Quý" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPeriodMode(tab.id)}
                  className={`rounded-lg px-3 py-1.5 transition ${
                    periodMode === tab.id
                      ? "bg-indigo-600 text-white shadow-2xs"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative pt-6">
            <div className="flex h-60 items-end gap-1.5 sm:gap-2.5 border-b border-slate-200 pb-2 dark:border-slate-700">
              {periodBuckets.map((bucket) => {
                const heightPct =
                  bucket.revenue > 0
                    ? Math.max(6, Math.round((bucket.revenue / maxBucketRevenue) * 100))
                    : 0;
                return (
                  <div
                    key={bucket.key}
                    className="group relative flex h-full flex-1 flex-col items-center justify-end"
                    title={`${bucket.fullLabel}: ${formatVnd(bucket.revenue)} (${bucket.count} đơn)`}
                  >
                    <div className="pointer-events-none absolute -top-7 z-10 hidden whitespace-nowrap rounded-lg bg-slate-900 px-2 py-1 text-[10px] font-semibold text-white shadow-md group-hover:block dark:bg-slate-700">
                      {bucket.fullLabel}: {formatVnd(bucket.revenue)} ({bucket.count} đơn)
                    </div>
                    {bucket.revenue > 0 && (
                      <span className="mb-1 hidden text-[10px] font-bold text-slate-600 dark:text-slate-300 sm:block">
                        {bucket.revenue >= 1_000_000
                          ? `${(bucket.revenue / 1_000_000).toFixed(1)}M`
                          : `${Math.round(bucket.revenue / 1000)}k`}
                      </span>
                    )}
                    <div
                      style={{ height: bucket.revenue > 0 ? `${heightPct}%` : "3px" }}
                      className={`w-full max-w-[34px] rounded-t-lg transition-all duration-300 ${
                        bucket.revenue > 0
                          ? "bg-gradient-to-t from-indigo-600 to-sky-400 group-hover:from-indigo-500 group-hover:to-sky-300"
                          : "bg-slate-200 dark:bg-slate-800"
                      }`}
                    />
                  </div>
                );
              })}
            </div>
            <div className="mt-2 flex gap-1.5 sm:gap-2.5">
              {periodBuckets.map((bucket) => (
                <div
                  key={bucket.key}
                  className="flex-1 truncate text-center text-[10px] font-medium text-slate-500 dark:text-slate-400"
                >
                  {bucket.label}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Doanh thu theo từng lộ trình học */}
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 border-b border-slate-100 pb-4 dark:border-slate-800">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Doanh Thu Theo Lộ Trình Học
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Xếp hạng các lộ trình có doanh thu cao nhất
            </p>
          </div>

          {roadmapStats.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              Chưa có dữ liệu giao dịch trong phạm vi đã chọn.
            </p>
          ) : (
            <div className="max-h-72 space-y-3.5 overflow-y-auto pr-1">
              {roadmapStats.map((item) => (
                <div key={item.roadmap_id} className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-200 line-clamp-1">
                      {item.roadmap_title}
                    </span>
                    <span className="shrink-0 font-bold text-emerald-600 dark:text-emerald-400">
                      {formatVnd(item.revenue)}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      style={{ width: `${Math.max(item.revenue > 0 ? 4 : 0, item.sharePct)}%` }}
                      className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      {item.completedCount} thành công
                      {item.pendingCount > 0 ? ` · ${item.pendingCount} chờ` : ""}
                    </span>
                    <span>{item.sharePct}% tổng doanh thu</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Bộ lọc & Bảng danh sách giao dịch */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-col gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Danh Sách Giao Dịch & Đơn Hàng
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Hiển thị {filteredOrders.length} / {data.orders.length} giao dịch
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm mã đơn, tên học viên, email..."
              aria-label="Tìm kiếm giao dịch"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800"
            />

            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as StatusFilter);
                setPage(1);
              }}
              aria-label="Lọc theo trạng thái"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Tất cả trạng thái</option>
              <option value="completed">Thành công</option>
              <option value="pending">Đang chờ</option>
              <option value="failed">Thất bại</option>
              <option value="cancelled">Đã hủy</option>
            </select>

            <select
              value={teacherFilter}
              onChange={(e) => {
                setTeacherFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Lọc theo giảng viên"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Tất cả giảng viên</option>
              {(data.teachers || []).map((teacher) => (
                <option key={teacher.id} value={teacher.id}>
                  {teacher.name}
                </option>
              ))}
            </select>

            <select
              value={roadmapFilter}
              onChange={(e) => {
                setRoadmapFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Lọc theo lộ trình"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Tất cả lộ trình học</option>
              {data.roadmaps.map((rm) => (
                <option key={rm.id} value={rm.id}>
                  {rm.title}
                </option>
              ))}
            </select>

            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              aria-label="Từ ngày"
              title="Từ ngày"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800"
            />

            <div className="flex gap-2">
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                aria-label="Đến ngày"
                title="Đến ngày"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800"
              />
              {(search ||
                statusFilter !== "all" ||
                teacherFilter !== "all" ||
                roadmapFilter !== "all" ||
                dateFrom ||
                dateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("all");
                    setTeacherFilter("all");
                    setRoadmapFilter("all");
                    setDateFrom("");
                    setDateTo("");
                    setPage(1);
                  }}
                  className="shrink-0 rounded-xl border border-slate-200 px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Xóa lọc
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:border-slate-700">
                <th className="px-3 py-3">Mã đơn hàng</th>
                <th className="px-3 py-3">Học viên</th>
                <th className="px-3 py-3">Lộ trình học</th>
                <th className="px-3 py-3 text-right">Số tiền</th>
                <th className="px-3 py-3">Thời gian</th>
                <th className="px-3 py-3">Trạng thái</th>
                <th className="px-3 py-3 text-right">Can thiệp thủ công</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {pagedOrders.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-12 text-center text-sm text-slate-500"
                  >
                    Không có giao dịch nào phù hợp với điều kiện lọc.
                  </td>
                </tr>
              ) : (
                pagedOrders.map((order) => {
                  const statusMeta = STATUS_META[order.status];
                  const isBusy = busyOrderId === order.id;

                  return (
                    <tr
                      key={order.id}
                      className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-3 py-3.5 align-top">
                        <div className="font-mono font-bold text-slate-900 dark:text-white">
                          {order.order_code}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {METHOD_LABEL[order.payment_method] || order.payment_method}
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-top">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {order.student_name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {order.student_email}
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-top">
                        <div className="max-w-[230px] font-medium text-slate-800 dark:text-slate-200">
                          {order.roadmap_title}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          GV: {order.teacher_name}
                        </div>
                        <div className="mt-0.5 text-[11px]">
                          {order.has_access ? (
                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                              ● Đã cấp quyền học
                            </span>
                          ) : (
                            <span className="text-slate-400">
                              ○ Chưa mở khóa lộ trình
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-3 py-3.5 text-right align-top font-bold text-slate-900 dark:text-white whitespace-nowrap">
                        {formatVnd(order.amount)}
                      </td>

                      <td className="px-3 py-3.5 align-top text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <div>Tạo: {formatDateTime(order.created_at)}</div>
                        {order.paid_at && (
                          <div className="mt-0.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                            TT: {formatDateTime(order.paid_at)}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-3.5 align-top whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusMeta.badgeClass}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} />
                          {statusMeta.label}
                        </span>
                      </td>

                      <td className="px-3 py-3.5 text-right align-top whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          {(order.status !== "completed" || !order.has_access) && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmActivateOrder(order)}
                              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-indigo-700 disabled:opacity-50"
                            >
                              {order.status === "completed"
                                ? "Đồng bộ quyền học"
                                : "Kích hoạt lộ trình"}
                            </button>
                          )}
                          {order.status === "pending" && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmFailOrder(order)}
                              className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950/40"
                            >
                              Đánh dấu thất bại
                            </button>
                          )}
                          {order.status === "completed" && order.has_access && (
                            <span className="text-[11px] font-semibold text-slate-400">
                              Hoàn tất
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Phân trang */}
        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-500 dark:border-slate-800">
            <span>
              Trang <strong>{currentPage}</strong> / {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold disabled:opacity-40 dark:border-slate-700"
              >
                ← Trước
              </button>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold disabled:opacity-40 dark:border-slate-700"
              >
                Sau →
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Modal xác nhận kích hoạt thủ công đơn hàng */}
      {confirmActivateOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Xác nhận kích hoạt quyền truy cập lộ trình
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Bạn xác nhận học viên{" "}
              <strong>{confirmActivateOrder.student_name}</strong> đã chuyển khoản{" "}
              <strong>{formatVnd(confirmActivateOrder.amount)}</strong> cho đơn{" "}
              <span className="font-mono font-bold">
                {confirmActivateOrder.order_code}
              </span>{" "}
              (lộ trình <strong>{confirmActivateOrder.roadmap_title}</strong>)?
              Hệ thống sẽ chuyển trạng thái sang <strong>Thành công</strong> và mở khóa lộ trình ngay lập tức.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={busyOrderId === confirmActivateOrder.id}
                onClick={() => setConfirmActivateOrder(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busyOrderId === confirmActivateOrder.id}
                onClick={() =>
                  void handleOrderAction(confirmActivateOrder, "activate")
                }
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {busyOrderId === confirmActivateOrder.id
                  ? "Đang kích hoạt..."
                  : "Xác nhận kích hoạt"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal xác nhận đánh dấu thất bại */}
      {confirmFailOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Đánh dấu giao dịch thất bại
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Đơn hàng{" "}
              <span className="font-mono font-bold">
                {confirmFailOrder.order_code}
              </span>{" "}
              sẽ được chuyển sang trạng thái <strong>Thất bại</strong> (dữ liệu giao dịch vẫn được lưu trữ vĩnh viễn để đối soát).
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={busyOrderId === confirmFailOrder.id}
                onClick={() => setConfirmFailOrder(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={busyOrderId === confirmFailOrder.id}
                onClick={() =>
                  void handleOrderAction(confirmFailOrder, "mark_failed")
                }
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {busyOrderId === confirmFailOrder.id
                  ? "Đang cập nhật..."
                  : "Xác nhận thất bại"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal tạo & kích hoạt thủ công đơn chuyển khoản trực tiếp */}
      {manualModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={(e) => void handleCreateManualOrder(e)}
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Kích hoạt chuyển khoản trực tiếp cho học viên
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Dùng khi học viên chuyển khoản trực tiếp ngoài cổng thanh toán và chưa có mã đơn hàng trên hệ thống.
            </p>

            <div className="mt-4 space-y-3">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Học viên
                <select
                  value={manualUserId}
                  onChange={(e) => setManualUserId(e.target.value)}
                  required
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-normal dark:border-slate-700 dark:bg-slate-800"
                >
                  {data.students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name} ({st.email})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Lộ trình học
                <select
                  value={manualRoadmapId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setManualRoadmapId(nextId);
                    const found = data.roadmaps.find((r) => r.id === nextId);
                    if (found) setManualAmount(String(found.price));
                  }}
                  required
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-normal dark:border-slate-700 dark:bg-slate-800"
                >
                  {data.roadmaps.map((rm) => (
                    <option key={rm.id} value={rm.id}>
                      {rm.title} ({formatVnd(rm.price)})
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Số tiền thực nhận (VND)
                  <input
                    type="number"
                    min="0"
                    value={manualAmount}
                    onChange={(e) => setManualAmount(e.target.value)}
                    required
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-normal dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Mã tham chiếu (tùy chọn)
                  <input
                    type="text"
                    value={manualOrderCode}
                    onChange={(e) => setManualOrderCode(e.target.value)}
                    placeholder="Tự sinh nếu để trống"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-normal uppercase dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={submittingManual}
                onClick={() => setManualModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={submittingManual || data.students.length === 0 || data.roadmaps.length === 0}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {submittingManual ? "Đang lưu & kích hoạt..." : "Ghi nhận & mở khóa lộ trình"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
