"use client";

import { useState, useTransition } from "react";
import { FileText, Plus, Pencil, Trash2, Sparkles, Copy, Check } from "lucide-react";
import { useConfirm } from "@/context/ConfirmContext";
import { TEMPLATE_CATEGORIES } from "@/lib/contacts/constants";
import {
  type MessageTemplateChannel,
  type MessageTemplateRow,
  deleteMessageTemplateAction,
  saveMessageTemplateAction,
  seedStarterTemplatesAction,
} from "@/app/app/templates/actions";
import type { ActiveChannelOption } from "@/lib/channels/active-channels";

const CHANNEL_BADGE: Record<MessageTemplateChannel, { label: string; cls: string }> = {
  all: { label: "Todos", cls: "bg-brand-50 text-brand-700" },
  whatsapp: { label: "WhatsApp", cls: "bg-emerald-50 text-emerald-700" },
  instagram: { label: "Instagram", cls: "bg-pink-50 text-pink-700" },
  site: { label: "Chatbot do Site", cls: "bg-indigo-50 text-indigo-700" },
};

const PLACEHOLDERS = [
  "{{primeiro_nome}}",
  "{{nome}}",
  "{{empresa}}",
  "{{telefone}}",
  "{{email}}",
];

export function TemplatesManager({
  initialTemplates,
  migrationPending,
  activeChannels = [
    { id: "whatsapp", shortLabel: "WhatsApp", onlyLabel: "Somente WhatsApp", active: true },
    { id: "instagram", shortLabel: "Instagram", onlyLabel: "Somente Instagram", active: true },
  ],
}: {
  initialTemplates: MessageTemplateRow[];
  migrationPending: boolean;
  activeChannels?: ActiveChannelOption[];
}) {
  const confirmDialog = useConfirm();
  const [templates, setTemplates] = useState<MessageTemplateRow[]>(initialTemplates);
  const [isPending, startTransition] = useTransition();
  const [channelFilter, setChannelFilter] = useState<MessageTemplateChannel>("all");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Modal de Criação / Edição
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Comercial");
  const [channel, setChannel] = useState<MessageTemplateChannel>("all");
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  function openNew() {
    setEditingId(undefined);
    setName("");
    setCategory("Comercial");
    setChannel("all");
    setContent("");
    setModalError(null);
    setModalOpen(true);
  }

  function openEdit(t: MessageTemplateRow) {
    setEditingId(t.id);
    setName(t.name);
    setCategory(t.category);
    setChannel(t.channel);
    setContent(t.content);
    setModalError(null);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setModalError(null);
    const res = await saveMessageTemplateAction({ id: editingId, name, category, channel, content });
    setSaving(false);

    if (!res.ok || !res.template) {
      setModalError(res.error || "Erro ao salvar template.");
      return;
    }

    const saved = res.template;
    setTemplates((prev) =>
      editingId ? prev.map((t) => (t.id === saved.id ? saved : t)) : [saved, ...prev],
    );
    setModalOpen(false);
    setFeedback({ type: "success", text: `Template "${saved.name}" salvo com sucesso!` });
  }

  async function handleDelete(t: MessageTemplateRow) {
    const ok = await confirmDialog({
      title: "Excluir template",
      description: `Deseja excluir permanentemente o template "${t.name}"?`,
      confirmLabel: "Excluir template",
      danger: true,
    });
    if (!ok) return;
    startTransition(async () => {
      const res = await deleteMessageTemplateAction(t.id);
      if (res.ok) {
        setTemplates((prev) => prev.filter((x) => x.id !== t.id));
        setFeedback({ type: "success", text: `Template "${t.name}" excluído.` });
      } else {
        setFeedback({ type: "error", text: res.error || "Erro ao excluir." });
      }
    });
  }

  function handleSeedStarters() {
    startTransition(async () => {
      const res = await seedStarterTemplatesAction();
      if (res.ok && res.templates) {
        setTemplates((prev) => [...res.templates!, ...prev]);
        setFeedback({ type: "success", text: "Modelos iniciais criados com sucesso!" });
      } else {
        setFeedback({ type: "error", text: res.error || "Erro ao criar modelos iniciais." });
      }
    });
  }

  const visible = templates.filter((t) => channelFilter === "all" || t.channel === channelFilter || t.channel === "all");

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 flex items-center gap-2">
            <FileText className="h-6 w-6 text-brand-600" />
            Templates de Mensagens
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Crie respostas rápidas para preenchimento automático ao enviar mensagens pelos Contatos ou Inbox.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {templates.length === 0 && !migrationPending && (
            <button
              type="button"
              disabled={isPending}
              onClick={handleSeedStarters}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
            >
              <Sparkles className="h-4 w-4 text-amber-500" />
              Gerar Modelos Iniciais
            </button>
          )}
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700"
          >
            <Plus className="h-4 w-4" />
            Novo Template
          </button>
        </div>
      </div>

      {migrationPending && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <strong>Atenção:</strong> A tabela <code>message_templates</code> ainda não foi criada no Supabase. Aplique a migration{" "}
          <code>supabase/migrations/0008_contacts_crm_and_templates.sql</code> no SQL Editor.
        </div>
      )}

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          <span>{feedback.text}</span>
          <button onClick={() => setFeedback(null)} className="font-bold opacity-60 hover:opacity-100">
            ✕
          </button>
        </div>
      )}

      {/* Filtro por canal */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: "all" as const, label: "Todos" },
            ...activeChannels.map((c) => ({ id: c.id, label: c.shortLabel })),
          ]
        ).map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setChannelFilter(c.id)}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
              channelFilter === c.id ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="card p-10 text-center space-y-3">
          <p className="text-sm font-medium text-zinc-700">Nenhum template cadastrado ainda.</p>
          <p className="text-xs text-zinc-500">
            Crie seus próprios modelos com variáveis dinâmicas como <code>{"{{nome}}"}</code> e <code>{"{{empresa}}"}</code>.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {visible.map((t) => (
            <div key={t.id} className="card p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-zinc-900">{t.name}</h3>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-700">
                      {t.category}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        (CHANNEL_BADGE[t.channel] ?? CHANNEL_BADGE.all).cls
                      }`}
                    >
                      {(CHANNEL_BADGE[t.channel] ?? CHANNEL_BADGE.all).label}
                    </span>
                  </div>
                </div>
                <p className="whitespace-pre-wrap rounded-xl bg-zinc-50 p-3 text-xs text-zinc-700 border border-zinc-100">
                  {t.content}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-zinc-100 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(t.content);
                    setCopiedId(t.id);
                    setTimeout(() => setCopiedId(null), 1500);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50"
                >
                  {copiedId === t.id ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedId === t.id ? "Copiado" : "Copiar"}
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(t)}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  <Pencil className="h-3.5 w-3.5" /> Editar
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleDelete(t)}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Excluir
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <h3 className="font-bold text-zinc-900">
                {editingId ? "Editar Template de Mensagem" : "Novo Template de Mensagem"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-600 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">Nome do template</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Primeiro Contato Comercial"
                  className="input w-full text-sm"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">Categoria</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value)} className="input w-full text-xs">
                    {TEMPLATE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">Canal</label>
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as MessageTemplateChannel)}
                    className="input w-full text-xs"
                  >
                    <option value="all">Todos os canais</option>
                    {activeChannels.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.onlyLabel}
                      </option>
                    ))}
                    {channel !== "all" && !activeChannels.some((c) => c.id === channel) && (
                      <option value={channel}>
                        Somente {(CHANNEL_BADGE[channel] ?? CHANNEL_BADGE.all).label}
                      </option>
                    )}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">Mensagem</label>
                <div className="mb-1.5 flex flex-wrap items-center gap-1">
                  <span className="text-[11px] text-zinc-500 mr-1">Variáveis:</span>
                  {PLACEHOLDERS.map((ph) => (
                    <button
                      key={ph}
                      type="button"
                      onClick={() => setContent((prev) => (prev ? `${prev} ${ph}` : ph))}
                      className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-[10px] text-zinc-700 hover:bg-brand-50 hover:text-brand-700"
                    >
                      {ph}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={5}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Olá {{primeiro_nome}}! Tudo bem?"
                  className="input w-full text-sm"
                  required
                />
              </div>

              {modalError && (
                <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-800">{modalError}</div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  {saving ? "Salvando..." : "Salvar Template"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
