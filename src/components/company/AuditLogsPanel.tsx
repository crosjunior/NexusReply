"use client";

import { useState, useTransition } from "react";
import { Filter, Loader2, RotateCcw, Search } from "lucide-react";
import { listAuditLogsFilteredAction, type FilteredAuditLogRow } from "@/app/app/company/mfa-actions";
import { fmtDateTime } from "@/lib/crm/format";
import { Badge, EmptyState } from "@/components/ui/page";

export interface InitialAuditLogItem {
  id: string;
  actor_email: string | null;
  action: string;
  entity: string;
  summary: string | null;
  severity: string;
  created_at: string;
}

const ACTION_OPTIONS = [
  { value: "", label: "Todas as ações" },
  { value: "login", label: "Login" },
  { value: "login_failed", label: "Falha de login" },
  { value: "mfa_enabled", label: "MFA ativado" },
  { value: "mfa_disabled", label: "MFA desativado" },
  { value: "mfa_verified", label: "MFA verificado" },
  { value: "mfa_failed", label: "MFA inválido" },
  { value: "mfa_reset", label: "Reset de MFA (admin)" },
  { value: "mfa_policy_enabled", label: "Exigência MFA ligada" },
  { value: "mfa_policy_disabled", label: "Exigência MFA desligada" },
  { value: "create", label: "Criação" },
  { value: "update", label: "Atualização" },
  { value: "delete", label: "Exclusão" },
  { value: "transfer", label: "Transferência" },
  { value: "connect", label: "Conexão de canal" },
  { value: "disconnect", label: "Desconexão de canal" },
  { value: "export", label: "Exportação" },
];

export function AuditLogsPanel({
  initialLogs,
  canViewAudit,
}: {
  initialLogs: InitialAuditLogItem[];
  canViewAudit: boolean;
}) {
  const [logs, setLogs] = useState<Array<InitialAuditLogItem | FilteredAuditLogRow>>(initialLogs);
  const [actorEmail, setActorEmail] = useState("");
  const [action, setAction] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!canViewAudit) {
    return (
      <div className="card space-y-3 p-5">
        <h2 className="text-sm font-bold text-zinc-900">Trilha de Auditoria</h2>
        <EmptyState
          title="Acesso restrito"
          description="Seu perfil de acesso não possui permissão para consultar registros de auditoria."
        />
      </div>
    );
  }

  function applyServerFilter(e?: React.FormEvent) {
    e?.preventDefault();
    setError(null);
    start(async () => {
      const res = await listAuditLogsFilteredAction({
        actorEmail,
        action,
        dateFrom,
        dateTo,
        search,
        limit: 300,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setLogs(res.data ?? []);
    });
  }

  function clearFilters() {
    setActorEmail("");
    setAction("");
    setDateFrom("");
    setDateTo("");
    setSearch("");
    setError(null);
    setLogs(initialLogs);
  }

  return (
    <div className="card space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-zinc-900">Trilha de Auditoria</h2>
          <p className="text-[11px] text-zinc-500">
            Filtre eventos por usuário, tipo de ação ou período ({logs.length} exibidos).
          </p>
        </div>
        <button type="button" onClick={clearFilters} disabled={pending} className="btn-ghost px-2.5 py-1 text-xs">
          <RotateCcw className="h-3.5 w-3.5" /> Limpar
        </button>
      </div>

      <form onSubmit={applyServerFilter} className="grid gap-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">Usuário (e-mail)</span>
          <input
            type="text"
            className="input bg-white text-xs"
            placeholder="ex.: maria@empresa.com"
            value={actorEmail}
            onChange={(e) => setActorEmail(e.target.value)}
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">Ação</span>
          <select className="input bg-white text-xs" value={action} onChange={(e) => setAction(e.target.value)}>
            {ACTION_OPTIONS.map((opt) => (
              <option key={opt.value || "all"} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">De</span>
          <input
            type="date"
            className="input bg-white text-xs"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">Até</span>
          <input
            type="date"
            className="input bg-white text-xs"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
          />
        </label>

        <div className="flex items-end gap-1.5 sm:col-span-2 lg:col-span-1">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              className="input bg-white pl-8 text-xs"
              placeholder="Texto..."
              aria-label="Buscar resumo ou entidade"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button type="submit" disabled={pending} className="btn-primary shrink-0 px-3 py-1.5 text-xs">
            {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Filter className="h-3.5 w-3.5" />}
            Filtrar
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>
      )}

      <div className="max-h-[480px] space-y-2 overflow-y-auto pr-1">
        {logs.map((a) => (
          <div key={a.id} className="rounded-xl border border-zinc-200 p-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-zinc-900">{a.summary || `${a.action} ${a.entity}`}</span>
              <Badge
                className={
                  a.severity === "critical"
                    ? "bg-red-50 text-red-700"
                    : a.severity === "warning"
                      ? "bg-amber-50 text-amber-700"
                      : "bg-zinc-100 text-zinc-600"
                }
              >
                {a.action}
              </Badge>
            </div>
            <div className="mt-1 text-[11px] text-zinc-400">
              {a.actor_email || "sistema"} · {a.entity} · {fmtDateTime(a.created_at)}
            </div>
          </div>
        ))}
        {logs.length === 0 && <EmptyState title="Sem registros de auditoria para os filtros informados" />}
      </div>
    </div>
  );
}
