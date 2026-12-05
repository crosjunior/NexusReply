/** Utilitários de formatação (pt-BR, fuso de Brasília). */

export function fmtMoney(value: number | string | null | undefined, currency = "BRL"): string {
  const n = Number(value) || 0;
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
}

export function fmtDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

export function fmtDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
}

export function timeAgo(iso?: string | null): string {
  if (!iso) return "—";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "agora";
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  if (s < 30 * 86400) return `${Math.floor(s / 86400)} d`;
  return fmtDate(iso);
}

export function pct(part: number, total: number): number {
  if (!total) return 0;
  return Math.round((part / total) * 100);
}

export const PRIORITY_STYLES: Record<string, string> = {
  P1: "bg-red-600 text-white",
  P2: "bg-orange-500 text-white",
  P3: "bg-amber-400 text-amber-950",
  P4: "bg-sky-500 text-white",
};

export const ACTIVITY_TYPE_LABELS: Record<string, string> = {
  task: "Tarefa",
  call: "Ligação",
  meeting: "Reunião",
  message: "Mensagem",
  note: "Nota",
  email: "E-mail",
};

export const LIFECYCLE_LABELS: Record<string, string> = {
  subscriber: "Assinante",
  lead: "Lead",
  mql: "Lead qualificado (MQL)",
  sql: "Oportunidade (SQL)",
  customer: "Cliente",
  evangelist: "Promotor",
  inactive: "Inativo",
};
