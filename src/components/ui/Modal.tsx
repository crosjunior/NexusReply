"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl" | "2xl";
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !mounted) return null;
  const widths = {
    sm: "max-w-lg",
    md: "max-w-3xl",
    lg: "max-w-4xl",
    xl: "max-w-5xl",
    "2xl": "max-w-6xl",
  };
  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="absolute inset-0" onClick={onClose} />
      <div
        className={`relative flex max-h-[94vh] w-full ${widths[size]} flex-col overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-theme-xl ring-1 ring-black/5 dark:border-gray-800 dark:bg-charcoal-900`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-cyan-electric/25 bg-navy-900 px-6 py-4 text-white">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-white">{title}</h3>
            {subtitle && <p className="truncate text-xs text-slate-300">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-white/70 transition hover:bg-white/10 hover:text-white"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5 text-navy-900 dark:text-white/90">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-gray-100 bg-gray-50/80 px-6 py-3.5 dark:border-gray-800 dark:bg-white/[0.02]">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function Field({
  label,
  children,
  hint,
  required,
  className,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
  required?: boolean;
  className?: string;
}) {
  return (
    <label className={`block ${className ?? ""}`}>
      <span className="label">
        {label}
        {required && <span className="text-error-500"> *</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-gray-400 dark:text-gray-500">{hint}</span>}
    </label>
  );
}

export function Feedback({ message, onClose }: { message: { ok: boolean; text: string } | null; onClose?: () => void }) {
  if (!message) return null;
  return (
    <div
      role="status"
      className={`flex items-start justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
        message.ok
          ? "border-success-200 bg-success-50 text-success-800 dark:border-success-500/30 dark:bg-success-500/15 dark:text-success-300"
          : "border-error-200 bg-error-50 text-error-700 dark:border-error-500/30 dark:bg-error-500/15 dark:text-error-300"
      }`}
    >
      <span>{message.text}</span>
      {onClose && (
        <button type="button" onClick={onClose} className="font-bold opacity-60 hover:opacity-100" aria-label="Fechar aviso">
          ×
        </button>
      )}
    </div>
  );
}
