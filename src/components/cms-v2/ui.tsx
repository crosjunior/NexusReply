"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { useCmsHref, useToasts } from "@/lib/cms-v2/store";

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export function Card({
  children,
  className,
  title,
  actions,
}: {
  children: ReactNode;
  className?: string;
  title?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03]",
        className,
      )}
    >
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-5 py-4 dark:border-gray-800">
          <h3 className="text-base font-semibold text-gray-800 dark:text-white/90">{title}</h3>
          <div className="flex flex-wrap gap-2">{actions}</div>
        </div>
      )}
      <div className="p-5">{children}</div>
    </div>
  );
}

export function PageHeader({
  title,
  desc,
  crumbs,
  actions,
}: {
  title: ReactNode;
  desc?: ReactNode;
  crumbs?: { label: string; to?: string }[];
  actions?: ReactNode;
}) {
  const cmsHref = useCmsHref();
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {crumbs && (
          <nav className="mb-1 flex flex-wrap items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400">
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-1.5">
                {c.to ? (
                  <Link className="hover:text-brand-500" href={cmsHref(c.to)}>
                    {c.label}
                  </Link>
                ) : (
                  <span>{c.label}</span>
                )}
                {i < crumbs.length - 1 && <span aria-hidden>/</span>}
              </span>
            ))}
          </nav>
        )}
        <h1 className="text-2xl font-semibold tracking-tight text-gray-800 dark:text-white/90">{title}</h1>
        {desc && <p className="mt-1 max-w-3xl text-sm text-gray-500 dark:text-gray-400">{desc}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

type BtnProps = {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "outline" | "danger" | "ghost";
  size?: "sm" | "md";
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
  to?: string;
  title?: string;
};

export function Btn({
  children,
  onClick,
  variant = "primary",
  size = "md",
  disabled,
  type = "button",
  className,
  to,
  title,
}: BtnProps) {
  const cmsHref = useCmsHref();
  const cls = cn(
    "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer",
    size === "sm" ? "h-9 px-3 text-sm" : "h-10 px-4 text-sm",
    variant === "primary" && "bg-brand-500 text-white shadow-xs hover:bg-brand-600",
    variant === "outline" &&
      "bg-white text-gray-700 ring-1 ring-gray-300 ring-inset hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-700 dark:hover:bg-white/5",
    variant === "danger" && "bg-error-500 text-white hover:bg-error-600",
    variant === "ghost" && "text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5",
    className,
  );
  if (to) {
    return (
      <Link href={cmsHref(to)} className={cls} title={title}>
        {children}
      </Link>
    );
  }
  return (
    <button type={type} className={cls} onClick={onClick} disabled={disabled} title={title}>
      {children}
    </button>
  );
}

export const inputCls =
  "h-10 w-full rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm text-gray-800 shadow-2xs placeholder:text-gray-400 focus:border-brand-400 focus:ring-3 focus:ring-brand-500/20 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-white/90 dark:placeholder:text-white/30 dark:focus:border-brand-700";

export function Label({
  children,
  htmlFor,
  hint,
}: {
  children: ReactNode;
  htmlFor?: string;
  hint?: string;
}) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
      {children}
      {hint && <span className="ms-1 font-normal text-gray-400">{hint}</span>}
    </label>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  id,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: ReactNode;
  id?: string;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-3 select-none" htmlFor={id}>
      <span className="relative">
        <input
          id={id}
          type="checkbox"
          className="peer sr-only"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="block h-6 w-11 rounded-full bg-gray-200 transition peer-checked:bg-brand-500 dark:bg-white/10" />
        <span className="absolute start-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-xs transition peer-checked:translate-x-5" />
      </span>
      {label && <span className="text-sm text-gray-700 dark:text-gray-300">{label}</span>}
    </label>
  );
}

export function Badge({
  children,
  color = "gray",
}: {
  children: ReactNode;
  color?: "gray" | "success" | "warning" | "error" | "brand" | "blue";
}) {
  const m = {
    gray: "bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-white/80",
    success: "bg-success-50 text-success-700 dark:bg-success-500/15 dark:text-success-400",
    warning: "bg-warning-50 text-warning-700 dark:bg-warning-500/15 dark:text-orange-400",
    error: "bg-error-50 text-error-700 dark:bg-error-500/15 dark:text-error-400",
    brand: "bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400",
    blue: "bg-blue-light-50 text-blue-light-600 dark:bg-blue-light-500/15 dark:text-blue-light-400",
  }[color];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap", m)}>
      {children}
    </span>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={cn(
          "relative max-h-[90vh] w-full overflow-y-auto rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl dark:border-gray-800 dark:bg-gray-900 sm:p-8",
          wide ? "max-w-4xl" : "max-w-xl",
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="absolute end-4 top-4 grid h-9 w-9 cursor-pointer place-items-center rounded-full bg-gray-100 text-gray-500 hover:bg-gray-200 hover:text-gray-800 dark:bg-gray-800 dark:text-gray-400 dark:hover:text-white"
        >
          ✕
        </button>
        <h3 className="mb-5 pe-10 text-xl font-semibold text-gray-800 dark:text-white/90">{title}</h3>
        {children}
        {footer && <div className="mt-6 flex flex-wrap justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

export function Empty({ children, icon = "📭" }: { children: ReactNode; icon?: string }) {
  return (
    <div className="rounded-xl border border-dashed border-gray-300 px-6 py-12 text-center text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
      <div className="mb-2 text-3xl" aria-hidden>
        {icon}
      </div>
      {children}
    </div>
  );
}

export function Spinner({ label = "Carregando…" }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 py-10 text-sm text-gray-500 dark:text-gray-400" role="status">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
      {label}
    </div>
  );
}

export function Toasts() {
  const list = useToasts();
  return (
    <div className="fixed end-4 bottom-4 z-[99999] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
      {list.map((t) => (
        <div
          key={t.id}
          className={cn(
            "rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg",
            t.kind === "ok" ? "bg-success-600" : "bg-error-600",
          )}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function SiteChips({ sites, all }: { sites: string[]; all: { slug: string; name: string }[] }) {
  if (!sites.length) return <Badge>Nenhuma página</Badge>;
  return (
    <div className="flex flex-wrap gap-1">
      {sites.map((s) => (
        <Badge key={s} color="blue">
          {all.find((x) => x.slug === s)?.name ?? s}
        </Badge>
      ))}
    </div>
  );
}

export const fmtDate = (d?: string | null) =>
  d ? new Date(d.length === 10 ? `${d}T12:00` : d).toLocaleDateString("pt-BR") : "";

export const fmtDateTime = (d?: string | null) =>
  d ? new Date(d).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";
