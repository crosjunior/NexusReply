"use client";

import { useMemo, useState } from "react";
import { Archive, ArchiveRestore, Layers, Pencil, Plus, Trash2, X } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { CenteredModalPortal } from "@/components/layout/CenteredModalPortal";
import { Field } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/page";
import { useConfirm } from "@/context/ConfirmContext";
import {
  deleteQueue,
  saveQueue,
  seedOperationalPresets,
  toggleQueueArchive,
} from "@/app/app/company/actions";
import type { MemberAdminRow } from "@/components/company/DepartmentsAndTeamsTab";

export interface QueueMetadataItem {
  responsible_user_id?: string | null;
  archived?: boolean;
}

export interface QueueAdminRow {
  id: string;
  name: string;
  description: string | null;
  channels: string[];
  is_default: boolean;
}

const CHANNEL_OPTIONS = [
  { key: "whatsapp", label: "WhatsApp" },
  { key: "instagram", label: "Instagram" },
  { key: "portal", label: "Portal" },
  { key: "manual", label: "Manual" },
];

function memberLabel(m?: MemberAdminRow | null) {
  if (!m) return "Não definido";
  return m.display_name || m.email || m.user_id.slice(0, 8);
}

export function QueuesAdminSection({
  queues,
  queueMetadata,
  members,
  canManage,
  pending,
  run,
}: {
  queues: QueueAdminRow[];
  queueMetadata: Record<string, QueueMetadataItem>;
  members: MemberAdminRow[];
  canManage: boolean;
  pending: boolean;
  run: (fn: () => Promise<{ ok: boolean; error?: string }>, okText: string) => void;
}) {
  const confirmDialog = useConfirm();
  const [showArchived, setShowArchived] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<{
    id?: string;
    name: string;
    description: string;
    responsible_user_id: string;
    channels: string[];
    is_default: boolean;
    archived: boolean;
  }>({
    name: "",
    description: "",
    responsible_user_id: "",
    channels: ["whatsapp", "instagram", "portal", "manual"],
    is_default: false,
    archived: false,
  });

  const memberById = useMemo(() => {
    const map = new Map<string, MemberAdminRow>();
    for (const m of members) map.set(m.user_id, m);
    return map;
  }, [members]);

  const enrichedQueues = useMemo(
    () =>
      queues.map((q) => ({
        ...q,
        responsible_user_id: queueMetadata[q.id]?.responsible_user_id ?? null,
        archived: Boolean(queueMetadata[q.id]?.archived),
      })),
    [queues, queueMetadata],
  );

  const visibleQueues = useMemo(
    () => (showArchived ? enrichedQueues : enrichedQueues.filter((q) => !q.archived)),
    [enrichedQueues, showArchived],
  );

  function openNew() {
    setForm({
      name: "",
      description: "",
      responsible_user_id: "",
      channels: ["whatsapp", "instagram", "portal", "manual"],
      is_default: false,
      archived: false,
    });
    setModalOpen(true);
  }

  function openEdit(q: (typeof enrichedQueues)[number]) {
    setForm({
      id: q.id,
      name: q.name,
      description: q.description ?? "",
      responsible_user_id: q.responsible_user_id ?? "",
      channels: q.channels?.length ? q.channels : ["whatsapp", "instagram", "portal", "manual"],
      is_default: q.is_default,
      archived: q.archived,
    });
    setModalOpen(true);
  }

  function toggleChannel(ch: string) {
    setForm((prev) => ({
      ...prev,
      channels: prev.channels.includes(ch)
        ? prev.channels.filter((c) => c !== ch)
        : [...prev.channels, ch],
    }));
  }

  function handleSave() {
    if (!form.name.trim()) return;
    const wasEdit = Boolean(form.id);
    run(async () => {
      const res = await saveQueue({
        id: form.id,
        name: form.name,
        description: form.description,
        channels: form.channels.length ? form.channels : ["whatsapp", "instagram", "portal", "manual"],
        is_default: form.is_default,
        responsible_user_id: form.responsible_user_id || null,
        archived: form.archived,
      });
      if (res.ok) setModalOpen(false);
      return res;
    }, wasEdit ? "Fila atualizada." : "Fila criada.");
  }

  const columns: DataTableColumn<(typeof enrichedQueues)[number]>[] = [
    {
      key: "name",
      header: "Fila de Atendimento",
      sortable: true,
      sortValue: (q) => q.name,
      render: (q) => (
        <div className="min-w-[160px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-gray-900 dark:text-white/90">{q.name}</span>
            {q.is_default && <Badge className="bg-brand-50 text-brand-700">Padrão</Badge>}
            {q.archived && (
              <span className="rounded border border-gray-200 bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500">
                Arquivada
              </span>
            )}
          </div>
          {q.description && (
            <div className="mt-0.5 line-clamp-1 text-[11px] text-gray-500 dark:text-gray-400">
              {q.description}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "responsible",
      header: "Profissional Responsável",
      sortable: true,
      sortValue: (q) =>
        q.responsible_user_id ? memberLabel(memberById.get(q.responsible_user_id)) : "",
      render: (q) => (
        <span className="text-gray-700 dark:text-gray-300">
          {q.responsible_user_id ? memberLabel(memberById.get(q.responsible_user_id)) : "Não definido"}
        </span>
      ),
    },
    {
      key: "channels",
      header: "Canais",
      sortable: true,
      sortValue: (q) => (q.channels ?? []).join(", "),
      render: (q) => (
        <div className="flex flex-wrap gap-1">
          {(q.channels ?? []).map((ch) => (
            <span
              key={ch}
              className="rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[10px] font-medium capitalize text-gray-600 dark:border-gray-700 dark:bg-white/5 dark:text-gray-300"
            >
              {ch}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: "actions",
      header: "Ações",
      align: "center",
      headerClassName: "w-28",
      render: (q) =>
        canManage ? (
          <div className="flex items-center justify-center gap-1">
            <button
              type="button"
              title="Editar fila"
              onClick={() => openEdit(q)}
              className="rounded-lg p-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={q.archived ? "Reativar fila" : "Arquivar fila"}
              onClick={() =>
                run(
                  () => toggleQueueArchive(q.id, !q.archived),
                  q.archived ? "Fila reativada." : "Fila arquivada.",
                )
              }
              className="rounded-lg p-1.5 text-gray-500 transition hover:bg-amber-50 hover:text-amber-700 dark:hover:bg-amber-500/15 dark:hover:text-amber-300"
            >
              {q.archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              title="Excluir fila"
              onClick={async () => {
                const ok = await confirmDialog({
                  title: "Excluir fila de atendimento",
                  description: `Tem certeza que deseja excluir a fila "${q.name}"? Esta ação não pode ser desfeita.`,
                  confirmLabel: "Excluir fila",
                  danger: true,
                });
                if (!ok) return;
                run(() => deleteQueue(q.id), "Fila removida.");
              }}
              className="rounded-lg p-1.5 text-gray-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/15 dark:hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <span className="text-gray-300">—</span>
        ),
    },
  ];

  return (
    <>
      <DataTable
        data={visibleQueues}
        columns={columns}
        rowKey={(q) => q.id}
        defaultPageSize={10}
        defaultSortKey="name"
        headerTitle={`Filas de Atendimento (${visibleQueues.length})`}
        headerSubtitle="Gerencie as filas de atendimento, suas descrições e o profissional responsável por cada fila."
        searchPlaceholder="Pesquisar fila..."
        searchFilter={(q, query) => {
          const resp = q.responsible_user_id ? memberLabel(memberById.get(q.responsible_user_id)) : "";
          return `${q.name} ${q.description ?? ""} ${resp} ${(q.channels ?? []).join(" ")}`.toLowerCase().includes(query);
        }}
        toolbarExtra={
          <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-gray-500">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="accent-brand-500"
            />
            Arquivadas
          </label>
        }
        headerActions={
          canManage ? (
            <>
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  run(
                    () => seedOperationalPresets(),
                    "Equipes e filas operacionais aplicadas!",
                  )
                }
                className="btn-secondary text-xs"
              >
                <Layers className="h-3.5 w-3.5" /> Aplicar modelo operacional
              </button>
              <button type="button" onClick={openNew} className="btn-primary text-xs">
                <Plus className="h-3.5 w-3.5" /> Nova Fila
              </button>
            </>
          ) : undefined
        }
        emptyTitle="Nenhuma fila de atendimento cadastrada"
        emptyDescription="Clique em 'Nova Fila' ou aplique o modelo operacional."
      />

      <CenteredModalPortal open={modalOpen} onClose={() => setModalOpen(false)} maxWidthClass="max-w-lg">
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-6 py-4 dark:border-gray-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400">
              <Layers className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                {form.id ? "Editar Fila de Atendimento" : "Nova Fila de Atendimento"}
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Informe nome, descrição e o profissional responsável pela fila.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setModalOpen(false)}
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/10"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          <Field label="Nome da fila *">
            <input
              className="input text-xs"
              placeholder="Ex.: Suporte N2, Comercial, Manutenção"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </Field>

          <Field label="Profissional responsável *">
            <select
              className="input text-xs"
              value={form.responsible_user_id}
              onChange={(e) => setForm({ ...form, responsible_user_id: e.target.value })}
            >
              <option value="">Selecione o profissional responsável</option>
              {members.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {memberLabel(m)}{m.job_title ? ` — ${m.job_title}` : ""}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Descrição">
            <textarea
              rows={2}
              className="input text-xs"
              placeholder="Descreva os tipos de atendimentos roteados para esta fila..."
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </Field>

          <Field label="Canais vinculados">
            <div className="flex flex-wrap gap-2">
              {CHANNEL_OPTIONS.map((ch) => {
                const active = form.channels.includes(ch.key);
                return (
                  <button
                    key={ch.key}
                    type="button"
                    onClick={() => toggleChannel(ch.key)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/20 dark:text-brand-300"
                        : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-charcoal-900 dark:text-gray-300"
                    }`}
                  >
                    {ch.label}
                  </button>
                );
              })}
            </div>
          </Field>

          <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              checked={form.is_default}
              onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
              className="accent-brand-500"
            />
            Definir como fila padrão para novos chamados
          </label>

          <div className="flex items-center justify-end gap-2 border-t border-gray-100 pt-4 dark:border-gray-800">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary text-xs">
              Cancelar
            </button>
            <button
              type="button"
              disabled={pending || !form.name.trim()}
              onClick={handleSave}
              className="btn-primary text-xs"
            >
              {form.id ? "Salvar alterações" : "Criar fila"}
            </button>
          </div>
        </div>
      </CenteredModalPortal>
    </>
  );
}
