"use client";

import { useMemo, useState, useTransition } from "react";
import { Check, Pencil, Plus, Save, Search, Trash2, X } from "lucide-react";
import { useConfirm } from "@/context/ConfirmContext";
import {
  deleteTicketCategoryAction,
  saveTicketCategoryAction,
  type TicketCategoryRow,
} from "@/app/app/tickets/category-actions";
import { Badge, EmptyState } from "@/components/ui/page";

const COLOR_PRESETS = [
  "#3B82F6",
  "#0EA5E9",
  "#10B981",
  "#F59E0B",
  "#EF4444",
  "#8B5CF6",
  "#EC4899",
  "#64748B",
];

type QueueOpt = { id: string; name: string };

export function TicketCategoriesAdminTab({
  initialCategories,
  queues,
  canManage,
  onFeedback,
}: {
  initialCategories: TicketCategoryRow[];
  queues: QueueOpt[];
  canManage: boolean;
  onFeedback?: (msg: { ok: boolean; text: string } | null) => void;
}) {
  const confirmDialog = useConfirm();
  const [categories, setCategories] = useState<TicketCategoryRow[]>(initialCategories);
  const [pending, start] = useTransition();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");

  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState(COLOR_PRESETS[0]);
  const [defaultQueueId, setDefaultQueueId] = useState("");
  const [isActive, setIsActive] = useState(true);

  const queueMap = useMemo(() => new Map(queues.map((q) => [q.id, q.name])), [queues]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return categories.filter((c) => {
      if (statusFilter === "active" && !c.is_active) return false;
      if (statusFilter === "inactive" && c.is_active) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.description ?? "").toLowerCase().includes(q) ||
        (c.default_queue_id ? (queueMap.get(c.default_queue_id) ?? "").toLowerCase().includes(q) : false)
      );
    });
  }, [categories, query, statusFilter, queueMap]);

  function resetForm() {
    setEditingId(undefined);
    setName("");
    setDescription("");
    setColor(COLOR_PRESETS[0]);
    setDefaultQueueId("");
    setIsActive(true);
  }

  function startEdit(cat: TicketCategoryRow) {
    setEditingId(cat.id);
    setName(cat.name);
    setDescription(cat.description ?? "");
    setColor(cat.color || COLOR_PRESETS[0]);
    setDefaultQueueId(cat.default_queue_id ?? "");
    setIsActive(cat.is_active !== false);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    onFeedback?.(null);
    start(async () => {
      const res = await saveTicketCategoryAction({
        id: editingId,
        name,
        description,
        color,
        default_queue_id: defaultQueueId || null,
        is_active: isActive,
      });
      if (!res.ok || !res.data) {
        onFeedback?.({ ok: false, text: res.ok ? "Erro ao salvar categoria." : res.error });
        return;
      }
      const saved = res.data;
      setCategories((prev) =>
        editingId
          ? prev.map((c) => (c.id === saved.id ? saved : c))
          : [...prev, saved].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
      );
      onFeedback?.({
        ok: true,
        text: `Categoria "${saved.name}" ${editingId ? "atualizada" : "cadastrada"} com sucesso.`,
      });
      resetForm();
    });
  }

  async function handleDelete(cat: TicketCategoryRow) {
    if (!canManage) return;
    const confirmed = await confirmDialog({
      title: "Excluir categoria de chamado",
      description: `Deseja excluir a categoria "${cat.name}"? Chamados já classificados manterão o texto histórico, mas ela não aparecerá mais na lista de seleção.`,
      confirmLabel: "Excluir categoria",
      cancelLabel: "Cancelar",
      danger: true,
    });
    if (!confirmed) return;

    onFeedback?.(null);
    start(async () => {
      const res = await deleteTicketCategoryAction(cat.id);
      if (!res.ok) {
        onFeedback?.({ ok: false, text: res.error });
        return;
      }
      setCategories((prev) => prev.filter((c) => c.id !== cat.id));
      if (editingId === cat.id) resetForm();
      onFeedback?.({ ok: true, text: `Categoria "${cat.name}" excluída.` });
    });
  }

  const activeCount = categories.filter((c) => c.is_active).length;

  return (
    <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
      <div className="card h-fit space-y-4 p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-zinc-900">
              {editingId ? "Editar categoria" : "Nova categoria de chamado"}
            </h2>
            <p className="text-xs text-zinc-500">
              As categorias cadastradas aqui alimentam o campo Categoria nos chamados e no painel rápido.
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 text-[11px] font-semibold text-zinc-600 hover:bg-zinc-50"
            >
              <X className="h-3 w-3" />
              Cancelar
            </button>
          )}
        </div>

        {!canManage ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            Apenas administradores da empresa podem cadastrar, editar ou excluir categorias de chamados.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Nome da categoria *
              </label>
              <input
                required
                minLength={2}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Financeiro, Manutenção Elétrica, Dúvida Comercial"
                className="input text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Descrição e critérios de uso
              </label>
              <textarea
                rows={3}
                maxLength={300}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Quando a equipe deve escolher esta categoria..."
                className="input text-xs"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-zinc-700">
                Cor de identificação
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {COLOR_PRESETS.map((preset) => {
                  const selected = color.toLowerCase() === preset.toLowerCase();
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setColor(preset)}
                      style={{ backgroundColor: preset }}
                      aria-label={`Cor ${preset}`}
                      className={`flex h-7 w-7 items-center justify-center rounded-full border-2 transition ${
                        selected
                          ? "scale-105 border-zinc-900 ring-2 ring-brand-200"
                          : "border-white shadow-xs hover:scale-105"
                      }`}
                    >
                      {selected && <Check className="h-3.5 w-3.5 text-white" />}
                    </button>
                  );
                })}
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="h-7 w-9 cursor-pointer rounded border border-zinc-200 bg-white p-0.5"
                  title="Cor personalizada"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Fila sugerida (opcional)
              </label>
              <select
                value={defaultQueueId}
                onChange={(e) => setDefaultQueueId(e.target.value)}
                className="input text-xs"
              >
                <option value="">Sem fila padrão vinculada</option>
                {queues.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.name}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs font-medium text-zinc-700">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
              />
              Categoria ativa (visível para seleção nos chamados)
            </label>

            <div className="flex items-center justify-end gap-2 pt-1">
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="btn-secondary text-xs"
                  disabled={pending}
                >
                  Cancelar
                </button>
              )}
              <button type="submit" disabled={pending} className="btn-primary text-xs">
                {editingId ? <Save className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                {pending
                  ? "Salvando..."
                  : editingId
                    ? "Salvar alterações"
                    : "Cadastrar categoria"}
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-zinc-900">
              Categorias cadastradas ({categories.length})
            </h2>
            <p className="text-xs text-zinc-500">
              {activeCount} ativa{activeCount === 1 ? "" : "s"} · {categories.length - activeCount} inativa
              {categories.length - activeCount === 1 ? "" : "s"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar categoria..."
                className="input h-8 w-44 pl-8 text-xs"
              />
            </div>
            <div className="flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-[11px] font-semibold">
              {(
                [
                  { id: "all", label: "Todas" },
                  { id: "active", label: "Ativas" },
                  { id: "inactive", label: "Inativas" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`rounded-md px-2.5 py-1 transition ${
                    statusFilter === opt.id
                      ? "bg-white text-zinc-900 shadow-2xs"
                      : "text-zinc-500 hover:text-zinc-800"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            title={
              categories.length === 0
                ? "Nenhuma categoria cadastrada"
                : "Nenhuma categoria encontrada para o filtro"
            }
            description={
              categories.length === 0
                ? "Cadastre as categorias de chamados da empresa ao lado para padronizar a classificação e os relatórios."
                : "Ajuste a busca ou o filtro de status para visualizar outras categorias."
            }
          />
        ) : (
          <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
            {filtered.map((cat) => {
              const isEditing = editingId === cat.id;
              const queueName = cat.default_queue_id ? queueMap.get(cat.default_queue_id) : null;
              return (
                <div
                  key={cat.id}
                  className={`flex flex-wrap items-start justify-between gap-3 px-4 py-3 transition ${
                    isEditing ? "bg-brand-50/50" : "hover:bg-zinc-50/70"
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span
                      className="mt-1 h-3.5 w-3.5 shrink-0 rounded-full ring-2 ring-white shadow-2xs"
                      style={{ backgroundColor: cat.color || "#3B82F6" }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-zinc-900">{cat.name}</span>
                        <Badge color={cat.is_active ? "success" : "neutral"}>
                          {cat.is_active ? "Ativa" : "Inativa"}
                        </Badge>
                        {queueName && <Badge color="info">Fila: {queueName}</Badge>}
                      </div>
                      {cat.description && (
                        <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                          {cat.description}
                        </p>
                      )}
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => startEdit(cat)}
                        disabled={pending}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
                        title="Editar categoria"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(cat)}
                        disabled={pending}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50"
                        title="Excluir categoria"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
