import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";

export function PageContainer({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`app-container ${className}`}>{children}</div>;
}

export function PageHeader({
  title,
  description,
  icon: Icon,
  actions,
  breadcrumb,
}: {
  title: string;
  description?: string;
  icon?: LucideIcon;
  actions?: React.ReactNode;
  breadcrumb?: { label: string; href?: string }[];
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {breadcrumb && breadcrumb.length > 0 && (
          <nav className="mb-1.5 flex flex-wrap items-center gap-1 text-xs text-gray-500 dark:text-gray-400" aria-label="Breadcrumb">
            {breadcrumb.map((b, i) => (
              <span key={i} className="flex items-center gap-1">
                {b.href ? (
                  <Link href={b.href} className="transition hover:text-navy-900 dark:hover:text-white">
                    {b.label}
                  </Link>
                ) : (
                  <span className="font-medium text-gray-700 dark:text-gray-300">{b.label}</span>
                )}
                {i < breadcrumb.length - 1 && <ChevronRight className="h-3.5 w-3.5 text-gray-300 dark:text-gray-600" />}
              </span>
            ))}
          </nav>
        )}
        <div className="flex items-center gap-3">
          {Icon && (
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500 ring-1 ring-brand-500/15 dark:bg-brand-500/15 dark:text-cyan-electric dark:ring-cyan-electric/25">
              <Icon className="h-5 w-5" />
            </span>
          )}
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-bold tracking-tight text-navy-900 dark:text-white">{title}</h1>
            {description && <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">{description}</p>}
          </div>
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "brand",
  href,
  highlight = false,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: LucideIcon;
  tone?: "brand" | "cyan" | "navy" | "emerald" | "amber" | "red" | "sky" | "zinc";
  href?: string;
  highlight?: boolean;
}) {
  const tones: Record<string, string> = {
    brand: "bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400",
    cyan: "bg-cyan-50 text-cyan-600 ring-1 ring-cyan-electric/35 dark:bg-cyan-electric/15 dark:text-cyan-electric",
    navy: "bg-navy-900 text-cyan-electric dark:bg-navy-800 dark:text-cyan-electric",
    emerald: "bg-success-50 text-success-600 dark:bg-success-500/15 dark:text-success-400",
    amber: "bg-warning-50 text-warning-600 dark:bg-warning-500/15 dark:text-warning-400",
    red: "bg-error-50 text-error-600 dark:bg-error-500/15 dark:text-error-400",
    sky: "bg-blue-light-50 text-blue-light-600 dark:bg-blue-light-500/15 dark:text-blue-light-400",
    zinc: "bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300",
  };
  const body = (
    <div
      className={`${highlight ? "card-highlight" : "card hover:border-brand-300 dark:hover:border-cyan-electric/40"} h-full p-5 transition`}
    >
      <div className="flex items-start justify-between gap-3">
        {Icon && (
          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${tones[tone] ?? tones.brand}`}>
            <Icon className="h-5 w-5" />
          </span>
        )}
        <span className={`text-xs font-medium text-gray-500 dark:text-gray-400 ${Icon ? "text-right" : ""}`}>
          {label}
        </span>
      </div>
      <div className="mt-4 text-2xl font-bold tracking-tight text-navy-900 dark:text-white">{value}</div>
      {hint && <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">{hint}</div>}
    </div>
  );
  return href ? <Link href={href} className="block h-full">{body}</Link> : body;
}

export function ComponentCard({
  title,
  desc,
  actions,
  highlight = false,
  className = "",
  children,
}: {
  title: string;
  desc?: string;
  actions?: React.ReactNode;
  highlight?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`${highlight ? "card-highlight" : "card"} ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-6 py-4 dark:border-gray-800">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-navy-900 dark:text-white/95">{title}</h3>
          {desc && <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{desc}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
      <div className="p-5 sm:p-6">{children}</div>
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="card flex flex-col items-center justify-center gap-2 border-dashed p-10 text-center">
      <p className="text-sm font-semibold text-navy-900 dark:text-white/90">{title}</p>
      {description && <p className="max-w-md text-xs text-gray-500 dark:text-gray-400">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

const BADGE_VARIANTS = {
  light: {
    primary: "bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400",
    cyan: "bg-cyan-50 text-cyan-600 ring-1 ring-cyan-electric/30 dark:bg-cyan-electric/15 dark:text-cyan-electric",
    navy: "bg-navy-900/10 text-navy-900 dark:bg-white/10 dark:text-white",
    success: "bg-success-50 text-success-600 dark:bg-success-500/15 dark:text-success-400",
    warning: "bg-warning-50 text-warning-600 dark:bg-warning-500/15 dark:text-warning-400",
    error: "bg-error-50 text-error-600 dark:bg-error-500/15 dark:text-error-400",
    info: "bg-blue-light-50 text-blue-light-600 dark:bg-blue-light-500/15 dark:text-blue-light-400",
    neutral: "bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-300",
  },
  solid: {
    primary: "bg-brand-500 text-white",
    cyan: "bg-cyan-electric text-navy-900 font-semibold",
    navy: "bg-navy-900 text-white",
    success: "bg-success-500 text-white",
    warning: "bg-warning-500 text-white",
    error: "bg-error-500 text-white",
    info: "bg-blue-light-500 text-white",
    neutral: "bg-gray-600 text-white",
  },
} as const;

export function Badge({
  children,
  className = "",
  variant = "light",
  color,
}: {
  children: React.ReactNode;
  className?: string;
  variant?: "light" | "solid";
  color?: keyof typeof BADGE_VARIANTS.light;
}) {
  const paletteCls = color ? BADGE_VARIANTS[variant][color] : "";
  return (
    <span className={`inline-flex items-center justify-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${paletteCls} ${className}`}>
      {children}
    </span>
  );
}

export function BarList({ items, format }: { items: { label: string; value: number; color?: string }[]; format?: (n: number) => string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-3">
      {items.length === 0 && <li className="text-xs text-gray-400 dark:text-gray-500">Sem dados no período.</li>}
      {items.map((i) => (
        <li key={i.label} className="space-y-1.5">
          <div className="flex justify-between gap-2 text-xs">
            <span className="truncate font-medium text-gray-700 dark:text-gray-300">{i.label}</span>
            <span className="font-mono font-semibold text-navy-900 dark:text-white">{format ? format(i.value) : i.value}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${(i.value / max) * 100}%`, backgroundColor: i.color ?? "#3B82F6" }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
