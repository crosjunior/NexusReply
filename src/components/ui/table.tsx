import type { ReactNode } from "react";

export function TableContainer({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`overflow-hidden rounded-xl border border-gray-200 bg-white shadow-theme-xs dark:border-gray-800 dark:bg-charcoal-900 ${className}`}
    >
      <div className="max-w-full overflow-x-auto custom-scrollbar">{children}</div>
    </div>
  );
}

export function Table({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <table className={`min-w-full border-collapse ${className}`}>{children}</table>;
}

export function TableHeader({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <thead className={`border-b border-gray-200 bg-gray-50/40 dark:border-gray-800 dark:bg-white/[0.02] ${className}`}>{children}</thead>;
}

export function TableBody({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <tbody className={`divide-y divide-gray-100 dark:divide-gray-800 ${className}`}>{children}</tbody>;
}

export function TableRow({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <tr className={`transition-colors hover:bg-gray-50/80 dark:hover:bg-white/[0.02] ${className}`}>{children}</tr>;
}

export function TableCell({
  children,
  isHeader = false,
  className = "",
}: {
  children?: ReactNode;
  isHeader?: boolean;
  className?: string;
}) {
  const Tag = isHeader ? "th" : "td";
  const defaultCls = isHeader
    ? "border-r border-gray-100 last:border-r-0 px-4 py-3 text-start text-xs font-medium normal-case tracking-normal text-gray-600 dark:border-gray-800 dark:text-gray-400"
    : "border-b border-r border-gray-100 last:border-r-0 px-4 py-3 text-start text-xs text-gray-700 dark:border-gray-800 dark:text-gray-300";
  return <Tag className={`${defaultCls} ${className}`}>{children}</Tag>;
}
