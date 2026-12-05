import Link from "next/link";
import type { LucideIcon } from "lucide-react";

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
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {breadcrumb && breadcrumb.length > 0 && (
          <nav className="mb-1 flex flex-wrap items-center gap-1 text-xs text-zinc-500" aria-label="Breadcrumb">
            {breadcrumb.map((b, i) => (
              <span key={i} className="flex items-center gap-1">
                {b.href ? (
                  <Link href={b.href} className="hover:text-zinc-800">
                    {b.label}
                  </Link>
                ) : (
                  <span className="text-zinc-700">{b.label}</span>
                )}
                {i < breadcrumb.length - 1 && <span className="text-zinc-300">/</span>}
              </span>
            ))}
          </nav>
        )}
        <h1 className="flex items-center gap-2 text-2xl font-bold text-zinc-900">
          {Icon && <Icon className="h-6 w-6 text-brand-600" />}
          <span className="truncate">{title}</span>
        </h1>
        {description && <p className="mt-1 text-sm text-zinc-500">{description}</p>}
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
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: LucideIcon;
  tone?: "brand" | "emerald" | "amber" | "red" | "sky" | "zinc";
  href?: string;
}) {
  const tones: Record<string, string> = {
    brand: "bg-brand-50 text-brand-600",
    emerald: "bg-emerald-50 text-emerald-600",
    amber: "bg-amber-50 text-amber-600",
    red: "bg-red-50 text-red-600",
    sky: "bg-sky-50 text-sky-600",
    zinc: "bg-zinc-100 text-zinc-600",
  };
  const body = (
    <div className="card h-full p-4 transition hover:border-zinc-300">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-zinc-500">{label}</span>
        {Icon && (
          <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${tones[tone]}`}>
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
      <div className="mt-2 text-2xl font-extrabold text-zinc-900">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-zinc-500">{hint}</div>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="card flex flex-col items-center justify-center gap-2 border-dashed p-10 text-center">
      <p className="text-sm font-medium text-zinc-700">{title}</p>
      {description && <p className="max-w-md text-xs text-zinc-500">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Badge({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${className}`}>{children}</span>;
}

export function BarList({ items, format }: { items: { label: string; value: number; color?: string }[]; format?: (n: number) => string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-2.5">
      {items.length === 0 && <li className="text-xs text-zinc-400">Sem dados no período.</li>}
      {items.map((i) => (
        <li key={i.label} className="space-y-1">
          <div className="flex justify-between gap-2 text-xs">
            <span className="truncate text-zinc-700">{i.label}</span>
            <span className="font-mono font-semibold text-zinc-900">{format ? format(i.value) : i.value}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-zinc-100">
            <div className="h-full rounded-full" style={{ width: `${(i.value / max) * 100}%`, backgroundColor: i.color ?? "#7c3aed" }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
