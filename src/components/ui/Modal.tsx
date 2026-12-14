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
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-zinc-950/55 p-4 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0" onClick={onClose} />
      <div className={`relative flex max-h-[94vh] w-full ${widths[size]} flex-col overflow-hidden rounded-t-2xl border border-zinc-200/80 bg-white shadow-2xl ring-1 ring-black/5 sm:rounded-2xl`}>
        <div className="flex items-center justify-between gap-3 border-b border-zinc-100 bg-gradient-to-r from-brand-50/70 via-white to-white px-6 py-3.5">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-zinc-900">{title}</h3>
            {subtitle && <p className="truncate text-xs text-zinc-500">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700" aria-label="Fechar">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-4">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-zinc-100 bg-zinc-50/80 px-6 py-3">{footer}</div>}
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
        {required && <span className="text-red-500"> *</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-zinc-400">{hint}</span>}
    </label>
  );
}

export function Feedback({ message, onClose }: { message: { ok: boolean; text: string } | null; onClose?: () => void }) {
  if (!message) return null;
  return (
    <div
      role="status"
      className={`flex items-start justify-between gap-2 rounded-lg px-3 py-2 text-xs ${
        message.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"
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
