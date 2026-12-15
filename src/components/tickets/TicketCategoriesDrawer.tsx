"use client";

import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { Check, Pencil, Plus, Save, Tag, Trash2, X } from "lucide-react";
import { useConfirm } from "@/context/ConfirmContext";
import {
  deleteTicketCategoryAction,
  saveTicketCategoryAction,
  type TicketCategoryRow,
} from "@/app/app/tickets/category-actions";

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

type QueueOpt = { id: string; label: string };

export function TicketCategoriesDrawer({
  open,
  onClose,
  categories,
  queues,
  onCategoriesChange,
  onSelectCreated,
}: {
  open: boolean;
  onClose: () => void;
  categories: TicketCategoryRow[];
  queues: QueueOpt[];
  onCategoriesChange: (next: TicketCategoryRow[]) => void;
  onSelectCreated?: (category: TicketCategoryRow) => void;
}) {
  const confirmDialog = useConfirm();
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [pending, start] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState(COLOR_PRESETS[0]);
  const [defaultQueueId, setDefaultQueueId] = useState("");
  const [isActive, setIsActive] = useState(true);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (open) {
      setFeedback(null);
      const raf = requestAnimationFrame(() => setVisible(true));
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") onClose();
      };
      document.addEventListener("keydown", onKey);
      return () => {
        cancelAnimationFrame(raf);
        document.removeEventListener("keydown", onKey);
      };
    }
    setVisible(false);
  }, [open, onClose]);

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
    setFeedback(null);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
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
        setFeedback({ ok: false, text: res.ok ? "Erro ao salvar categoria." : res.error });
        return;
      }
      const saved = res.data;
      const nextList = editingId
        ? categories.map((c) => (c.id === saved.id ? saved : c))
        : [...categories, saved].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
      onCategoriesChange(nextList);
      if (!editingId && onSelectCreated) {
        onSelectCreated(saved);
      }
      setFeedback({
        ok: true,
        text: `Categoria "${saved.name}" ${editingId ? "atualizada" : "criada"} com sucesso.`,
      });
      resetForm();
    });
  }

  async function handleDelete(cat: TicketCategoryRow) {
    const ok = await confirmDialog({
      title: "Excluir categoria de chamado",
      description: `Excluir permanentemente a categoria "${cat.name}"?\nOs chamados existentes manterão o histórico, mas ela deixará de aparecer nas opções.`,
      confirmLabel: "Excluir categoria",
      danger: true,
    });
    if (!ok) return;
    start(async () => {
      const res = await deleteTicketCategoryAction(cat.id);
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      onCategoriesChange(categories.filter((c) => c.id !== cat.id));
      if (editingId === cat.id) resetForm();
      setFeedback({ ok: true, text: `Categoria "${cat.name}" excluída.` });
    });
  }

  if (!mounted || (!open && !visible)) return null;

  const queueLabelById = new Map(queues.map((q) => [q.id, q.label]));

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex justify-end transition-opacity duration-300 ${
        open && visible ? "bg-navy-950/45 opacity-100 backdrop-blur-[2px]" : "pointer-events-none bg-transparent opacity-0"
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Gerenciar categorias de chamados"
    >
      <aside
        className={`flex h-full w-full max-w-md flex-col border-l border-gray-200 bg-white shadow-2xl transition-transform duration-300 ease-out dark:border-white/10 dark:bg-charcoal-900 ${
          open && visible ? "translate-x-0" : "translate-x-full"
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-cyan-electric">
              <Tag className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-navy-900 dark:text-white">
                Categorias de Chamados
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Cadastre e edite as categorias disponíveis para classificação.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar painel"
            className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {feedback && (
            <div
              className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                feedback.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                  : "border-red-200 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
              }`}
            >
              <span>{feedback.text}</span>
              <button type="button" onClick={() => setFeedback(null)} className="ml-2 opacity-60 hover:opacity-100">
                ✕
              </button>
            </div>
          )}

          {/* Formulário Criar / Editar */}
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl border border-gray-200 bg-gray-50/70 p-4 space-y-3 dark:border-white/10 dark:bg-white/[0.03]"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-navy-900 dark:text-white flex items-center gap-1.5">
                {editingId ? <Pencil className="h-3.5 w-3.5 text-brand-500" /> : <Plus className="h-3.5 w-3.5 text-brand-500" />}
                {editingId ? "Editar categoria" : "Adicionar nova categoria"}
              </h4>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-[11px] font-medium text-gray-500 hover:text-navy-900 dark:hover:text-white"
                >
                  Cancelar edição
                </button>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-200">
                Nome da categoria *
              </label>
              <input
                required
                maxLength={80}
                className="input w-full text-sm"
                placeholder="Ex.: Manutenção Elétrica, Financeiro, Dúvida Técnica"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-200">
                Descrição e critérios de uso
              </label>
              <textarea
                rows={2}
                className="input w-full text-xs"
                placeholder="Explique quando o atendente deve escolher esta categoria..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-200">
                  Fila sugerida (opcional)
                </label>
                <select
                  className="input w-full text-xs"
                  value={defaultQueueId}
                  onChange={(e) => setDefaultQueueId(e.target.value)}
                >
                  <option value="">Nenhuma</option>
                  {queues.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-200">
                  Cor de identificação
                </label>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {COLOR_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      aria-label={`Cor ${c}`}
                      className={`flex h-6 w-6 items-center justify-center rounded-full transition ${
                        color === c ? "ring-2 ring-offset-2 ring-navy-900 dark:ring-white scale-110" : "opacity-80 hover:opacity-100"
                      }`}
                      style={{ backgroundColor: c }}
                    >
                      {color === c && <Check className="h-3 w-3 text-white" />}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                Categoria ativa
              </label>

              <button type="submit" disabled={pending || !name.trim()} className="btn-primary text-xs">
                <Save className="h-3.5 w-3.5" />
                {pending ? "Salvando..." : editingId ? "Salvar alterações" : "Criar categoria"}
              </button>
            </div>
          </form>

          {/* Lista das categorias existentes */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                Categorias cadastradas ({categories.length})
              </h4>
            </div>

            {categories.length === 0 ? (
              <div className="rounded-xl border border-dashed border-gray-200 p-6 text-center text-xs text-gray-500 dark:border-white/10">
                Nenhuma categoria cadastrada ainda. Crie a primeira acima.
              </div>
            ) : (
              <div className="space-y-2">
                {categories.map((cat) => {
                  const isEditingThis = editingId === cat.id;
                  const queueName = cat.default_queue_id ? queueLabelById.get(cat.default_queue_id) : null;
                  return (
                    <div
                      key={cat.id}
                      className={`flex items-start justify-between gap-2 rounded-xl border p-3 transition ${
                        isEditingThis
                          ? "border-brand-400 bg-brand-50/40 dark:border-cyan-electric/50 dark:bg-brand-500/10"
                          : "border-gray-200 bg-white hover:border-gray-300 dark:border-white/10 dark:bg-white/[0.02]"
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: cat.color || "#3B82F6" }}
                          />
                          <span className="text-xs font-bold text-navy-900 dark:text-white truncate">
                            {cat.name}
                          </span>
                          {!cat.is_active && (
                            <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500 dark:bg-white/10">
                              Inativa
                            </span>
                          )}
                          {queueName && (
                            <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-brand-700 dark:bg-brand-500/15 dark:text-cyan-electric">
                              Fila: {queueName}
                            </span>
                          )}
                        </div>
                        {cat.description && (
                          <p className="text-[11px] text-gray-500 dark:text-gray-400 line-clamp-2">
                            {cat.description}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEdit(cat)}
                          title="Editar categoria"
                          className="rounded-lg border border-gray-200 p-1.5 text-gray-600 transition hover:bg-gray-100 dark:border-white/10 dark:text-gray-300 dark:hover:bg-white/10"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => handleDelete(cat)}
                          title="Excluir categoria"
                          className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-600 transition hover:bg-red-100 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
