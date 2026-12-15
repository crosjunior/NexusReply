"use client";

import { AlertTriangle, Loader2, ShieldAlert } from "lucide-react";
import { Modal } from "./Modal";

export function ConfirmDialog({
  open,
  title,
  subtitle,
  children,
  confirmLabel,
  cancelLabel = "Cancelar",
  pending,
  error,
  danger = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  pending: boolean;
  error?: string | null;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={pending ? () => {} : onClose}
      title={title}
      subtitle={subtitle}
      size="sm"
      footer={
        <>
          <button
            type="button"
            disabled={pending}
            onClick={onClose}
            className="btn-secondary text-xs"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={onConfirm}
            className={`text-xs ${
              danger
                ? "btn bg-error-600 text-white shadow-xs hover:bg-error-700 focus-visible:ring-2 focus-visible:ring-error-500/40"
                : "btn-primary"
            }`}
          >
            {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex items-start gap-3.5">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
              danger
                ? "border-error-200 bg-error-50 text-error-600 dark:border-error-500/30 dark:bg-error-500/15 dark:text-error-400"
                : "border-brand-200 bg-brand-50 text-brand-600 dark:border-cyan-electric/30 dark:bg-brand-500/15 dark:text-cyan-electric"
            }`}
          >
            {danger ? <AlertTriangle className="h-5 w-5" /> : <ShieldAlert className="h-5 w-5" />}
          </div>
          <div className="min-w-0 flex-1 space-y-2 text-sm leading-relaxed text-gray-600 dark:text-gray-300">
            {children}
          </div>
        </div>
        {error && (
          <p
            role="alert"
            className="rounded-lg border border-error-200 bg-error-50 px-3 py-2 text-xs text-error-700 dark:border-error-500/30 dark:bg-error-500/15 dark:text-error-300"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
