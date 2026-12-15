"use client";

import { useState, useTransition } from "react";
import { Clock, Layers, Mail, Pencil, Phone, Plus, Search, Trash2, UserCheck, X } from "lucide-react";
import { useConfirm } from "@/context/ConfirmContext";
import { AREA_META, SERVICE_AREAS, normalizeArea, type ServiceArea } from "@/lib/crm/areas";
import {
  ALL_WEEKDAYS,
  BUSINESS_WEEKDAYS,
  DEFAULT_SERVICE_PERIOD,
  WEEKDAYS,
  formatServicePeriod,
  parseServicePeriod,
  type ServicePeriodValue,
  type WeekdayKey,
} from "@/lib/crm/service-period";
import { deleteQueueDetailAction, saveQueueDetailAction, type QueueDetailRow } from "@/app/app/queues/actions";

export interface QueueMemberOption {
  user_id: string;
  display_name: string | null;
  email: string | null;
  job_title?: string | null;
}

export function QueuesManager({
  initialQueues,
  members,
  canManage,
  isAdmin,
}: {
  initialQueues: QueueDetailRow[];
  members: QueueMemberOption[];
  canManage: boolean;
  isAdmin: boolean;
}) {
  const confirmDialog = useConfirm();
  const [queues, setQueues] = useState<QueueDetailRow[]>(initialQueues);
  const [areaFilter, setAreaFilter] = useState<ServiceArea | "all">("all");
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<{
    id?: string;
    name: string;
    area: ServiceArea;
    responsible_user_id: string;
    phone: string;
    email: string;
    period: ServicePeriodValue;
    description: string;
    is_default: boolean;
  }>({
    name: "",
    area: "relationship",
    responsible_user_id: "",
    phone: "",
    email: "",
    period: { ...DEFAULT_SERVICE_PERIOD, days: [...DEFAULT_SERVICE_PERIOD.days] },
    description: "",
    is_default: false,
  });

  const filtered = queues.filter((q) => {
    if (areaFilter !== "all" && normalizeArea(q.area) !== areaFilter) return false;
    if (search.trim()) {
      const s = search.trim().toLowerCase();
      const hay = [q.name, q.description, q.responsible_name, q.email, q.phone, q.service_period]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(s)) return false;
    }
    return true;
  });

  function openNew() {
    setForm({
      name: "",
      area: areaFilter === "all" ? "relationship" : areaFilter,
      responsible_user_id: "",
      phone: "",
      email: "",
      period: { ...DEFAULT_SERVICE_PERIOD, days: [...DEFAULT_SERVICE_PERIOD.days] },
      description: "",
      is_default: false,
    });
    setModalOpen(true);
  }

  function openEdit(q: QueueDetailRow) {
    setForm({
      id: q.id,
      name: q.name,
      area: normalizeArea(q.area),
      responsible_user_id: q.responsible_user_id ?? "",
      phone: q.phone ?? "",
      email: q.email ?? "",
      period: parseServicePeriod(q.service_period),
      description: q.description ?? "",
      is_default: q.is_default,
    });
    setModalOpen(true);
  }

  function toggleDay(day: WeekdayKey) {
    setForm((prev) => {
      const exists = prev.period.days.includes(day);
      const nextDays = exists
        ? prev.period.days.filter((d) => d !== day)
        : [...prev.period.days, day];
      return { ...prev, period: { ...prev.period, days: nextDays } };
    });
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (form.period.days.length === 0) {
      setFeedback({ ok: false, text: "Selecione pelo menos um dia da semana no período de atendimento." });
      return;
    }
    const formattedPeriod = formatServicePeriod(form.period);
    start(async () => {
      const res = await saveQueueDetailAction({
        id: form.id,
        name: form.name,
        area: form.area,
        responsible_user_id: form.responsible_user_id || null,
        phone: form.phone,
        email: form.email,
        service_period: formattedPeriod,
        description: form.description,
        is_default: form.is_default,
      });
      if (!res.ok || !res.data) {
        setFeedback({ ok: false, text: res.ok ? "Erro ao salvar fila." : res.error });
        return;
      }
      const saved = res.data;
      setQueues((prev) => (form.id ? prev.map((x) => (x.id === saved.id ? saved : x)) : [...prev, saved].sort((a, b) => a.name.localeCompare(b.name))));
      setModalOpen(false);
      setFeedback({ ok: true, text: `Fila "${saved.name}" ${form.id ? "atualizada" : "criada"} com sucesso.` });
    });
  }

  async function handleDelete(q: QueueDetailRow) {
    if (!isAdmin) return;
    const ok = await confirmDialog({
      title: "Excluir fila permanentemente",
      description: `Excluir permanentemente a fila "${q.name}"?\nEsta ação não pode ser desfeita.`,
      confirmLabel: "Excluir fila",
      danger: true,
    });
    if (!ok) return;
    start(async () => {
      const res = await deleteQueueDetailAction(q.id);
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setQueues((prev) => prev.filter((x) => x.id !== q.id));
      setFeedback({ ok: true, text: `Fila "${q.name}" excluída.` });
    });
  }

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="font-bold opacity-60 hover:opacity-100">
            ✕
          </button>
        </div>
      )}

      {/* Barra de filtros e ação */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAreaFilter("all")}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              areaFilter === "all" ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
            }`}
          >
            Todas ({queues.length})
          </button>
          {SERVICE_AREAS.map((ak) => {
            const meta = AREA_META[ak];
            const count = queues.filter((q) => normalizeArea(q.area) === ak).length;
            return (
              <button
                key={ak}
                type="button"
                onClick={() => setAreaFilter(ak)}
                className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  areaFilter === ak ? "border-brand-600 bg-brand-600 text-white" : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${areaFilter === ak ? "bg-white" : meta.dotClass}`} />
                {meta.shortLabel} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar fila ou responsável..."
              className="input pl-8 text-xs sm:w-60"
            />
          </div>
          {canManage && (
            <button type="button" onClick={openNew} className="btn-primary shrink-0 text-xs">
              <Plus className="h-3.5 w-3.5" /> Nova Fila
            </button>
          )}
        </div>
      </div>

      {/* Grid de Filas */}
      {filtered.length === 0 ? (
        <div className="card p-10 text-center text-sm text-zinc-500">
          Nenhuma fila encontrada neste filtro. Clique em <strong>Nova Fila</strong> para cadastrar.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((q) => {
            const meta = AREA_META[normalizeArea(q.area)];
            return (
              <div key={q.id} className="card flex flex-col justify-between p-4 space-y-3 hover:border-zinc-300 transition">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <Layers className="h-4 w-4 shrink-0 text-brand-600" />
                        <h3 className="truncate text-sm font-bold text-zinc-900">{q.name}</h3>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}>
                          {meta.label}
                        </span>
                        {q.is_default && (
                          <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700">
                            Padrão
                          </span>
                        )}
                      </div>
                    </div>

                    {canManage && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(q)}
                          title="Editar fila"
                          className="rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => handleDelete(q)}
                            title="Excluir fila"
                            className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-600 hover:bg-red-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {q.description && <p className="text-xs text-zinc-600 line-clamp-2">{q.description}</p>}
                </div>

                <div className="space-y-1.5 border-t border-zinc-100 pt-2.5 text-xs text-zinc-600">
                  <div className="flex items-center gap-2">
                    <UserCheck className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                    <span className="truncate">{q.responsible_name || "Sem responsável definido"}</span>
                  </div>
                  {q.service_period && (
                    <div className="flex items-center gap-2">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      <span className="truncate">{q.service_period}</span>
                    </div>
                  )}
                  {(q.phone || q.email) && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
                      {q.phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3 w-3" /> {q.phone}
                        </span>
                      )}
                      {q.email && (
                        <span className="inline-flex items-center gap-1 truncate">
                          <Mail className="h-3 w-3" /> {q.email}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Cadastrar / Editar Fila */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs" role="dialog" aria-modal="true">
          <div className="w-full max-w-xl rounded-2xl border border-zinc-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-4">
              <h3 className="text-base font-bold text-zinc-900">{form.id ? "Editar Fila de Atendimento" : "Nova Fila de Atendimento"}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3 p-5 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-zinc-700">Nome da fila *</label>
                  <input
                    required
                    className="input w-full text-sm"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Ex.: Suporte N1, Comercial, Financeiro"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-zinc-700">Área responsável *</label>
                  <select
                    value={form.area}
                    onChange={(e) => setForm({ ...form, area: e.target.value as ServiceArea })}
                    className="input w-full text-sm"
                  >
                    {SERVICE_AREAS.map((ak) => (
                      <option key={ak} value={ak}>
                        {AREA_META[ak].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-zinc-700">Profissional responsável</label>
                <select
                  value={form.responsible_user_id}
                  onChange={(e) => setForm({ ...form, responsible_user_id: e.target.value })}
                  className="input w-full text-sm"
                >
                  <option value="">Selecionar profissional...</option>
                  {members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.display_name || "Profissional"}
                      {m.job_title ? ` (${m.job_title})` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-semibold text-zinc-700">Período de atendimento</label>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-brand-700 border border-zinc-200">
                    {formatServicePeriod(form.period)}
                  </span>
                </div>

                {/* Campo 1: Dias da semana */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-zinc-600">Dias da semana</span>
                    <div className="flex items-center gap-1.5 text-[10px]">
                      <button
                        type="button"
                        onClick={() => setForm((p) => ({ ...p, period: { ...p.period, days: [...BUSINESS_WEEKDAYS] } }))}
                        className="rounded px-1.5 py-0.5 text-brand-700 hover:bg-brand-50 font-medium"
                      >
                        Seg–Sex
                      </button>
                      <button
                        type="button"
                        onClick={() => setForm((p) => ({ ...p, period: { ...p.period, days: [...ALL_WEEKDAYS] } }))}
                        className="rounded px-1.5 py-0.5 text-brand-700 hover:bg-brand-50 font-medium"
                      >
                        Todos
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-7 gap-1.5">
                    {WEEKDAYS.map((day) => {
                      const selected = form.period.days.includes(day.key);
                      return (
                        <button
                          key={day.key}
                          type="button"
                          title={day.label}
                          onClick={() => toggleDay(day.key)}
                          className={`rounded-lg border py-1.5 text-center text-xs font-semibold transition ${
                            selected
                              ? "border-brand-600 bg-brand-600 text-white shadow-xs"
                              : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100"
                          }`}
                        >
                          {day.short}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Campos 2 e 3: Horário de início, Horário de fim ou 24 horas */}
                <div className="grid gap-3 sm:grid-cols-3 items-end">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-600">Horário de início</label>
                    <input
                      type="time"
                      disabled={form.period.is24h}
                      className="input w-full text-sm disabled:opacity-50"
                      value={form.period.startTime}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, period: { ...p.period, startTime: e.target.value } }))
                      }
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-600">Horário de fim</label>
                    <input
                      type="time"
                      disabled={form.period.is24h}
                      className="input w-full text-sm disabled:opacity-50"
                      value={form.period.endTime}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, period: { ...p.period, endTime: e.target.value } }))
                      }
                    />
                  </div>
                  <label className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-50">
                    <input
                      type="checkbox"
                      checked={form.period.is24h}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, period: { ...p.period, is24h: e.target.checked } }))
                      }
                    />
                    24 horas
                  </label>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-zinc-700">Telefone / Plantão</label>
                  <input
                    className="input w-full text-sm"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="(13) 99999-0000"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-zinc-700">E-mail da fila</label>
                  <input
                    type="email"
                    className="input w-full text-sm"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="fila@empresa.com.br"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-zinc-700">Descrição e escopo</label>
                <textarea
                  rows={2}
                  className="input w-full text-sm"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Descreva quais demandas esta fila atende..."
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.is_default}
                  onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
                  className="rounded border-zinc-300"
                />
                Definir como fila padrão quando não houver outra especificada
              </label>

              <div className="flex justify-end gap-2 border-t border-zinc-100 pt-3">
                <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={pending} className="btn-primary text-xs">
                  {pending ? "Salvando..." : form.id ? "Salvar alterações" : "Criar fila"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
