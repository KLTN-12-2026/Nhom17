"use client";

import { useEffect, useId, useRef } from "react";

interface DeleteUserDialogProps {
  user: { name: string; email: string };
  permanent?: boolean;
  isDeleting: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function DeleteUserDialog({
  user,
  permanent = false,
  isDeleting,
  error,
  onCancel,
  onConfirm,
}: DeleteUserDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const action = permanent ? "Xóa vĩnh viễn" : "Chuyển vào thùng rác";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        if (!isDeleting) onCancel();
      }}
      style={{
        position: "fixed",
        inset: "50% auto auto 50%",
        margin: 0,
        transform: "translate(-50%, -50%)",
        maxHeight: "90dvh",
      }}
      className="w-[90vw] max-w-sm overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl backdrop:bg-slate-900/60 dark:border-slate-800 dark:bg-slate-900 sm:p-8"
    >
      <h3 id={titleId} className="text-lg font-bold text-slate-900 dark:text-white">
        {permanent ? "Xóa vĩnh viễn tài khoản?" : "Chuyển tài khoản vào thùng rác?"}
      </h3>
      <p id={descriptionId} className="mt-2 break-words text-sm leading-relaxed text-slate-600 dark:text-slate-300">
        Tài khoản <strong>{user.name}</strong> ({user.email}) {permanent
          ? "sẽ bị xóa vĩnh viễn. Các đề thi, bài làm và đơn hàng liên quan vẫn được lưu lại."
          : "sẽ bị khóa đăng nhập và chuyển vào thùng rác. Bạn có thể khôi phục tài khoản từ đó."}
      </p>

      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
          {error}
        </p>
      )}

      <div className="mt-6 flex justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={isDeleting}
          className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          Hủy
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={isDeleting}
          className="rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-rose-700 disabled:opacity-50"
        >
          {isDeleting ? "Đang xử lý..." : action}
        </button>
      </div>
    </dialog>
  );
}
