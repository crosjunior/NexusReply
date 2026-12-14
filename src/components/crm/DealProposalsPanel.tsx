"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Download,
  FileText,
  Plus,
  Send,
  Settings2,
  XCircle,
} from "lucide-react";
import { Field, Feedback, Modal } from "@/components/ui/Modal";
import { fmtDateTime, fmtMoney } from "@/lib/crm/format";
import {
  DEFAULT_PROPOSAL_TEMPLATE,
  PROPOSAL_STATUS_LABELS,
  PROPOSAL_STATUS_STYLES,
  calculateProposalTotals,
  type ProposalItem,
  type ProposalRow,
  type ProposalTemplateRow,
} from "@/lib/crm/proposals";
import {
  generateProposalAction,
  getProposalDownloadUrlAction,
  saveProposalTemplateAction,
  sendProposalWhatsappAction,
  updateProposalStatusAction,
} from "@/app/app/deals/proposal-actions";

export interface CatalogProductOption {
  id: string;
  name: string;
  sku: string | null;
  category: string | null;
  location: string | null;
  price: number;
  recurrence: string;
  attributes: Record<string, string>;
}

interface SelectedItemState {
  product_id: string;
  name: string;
  sku: string | null;
  category: string | null;
  location: string | null;
  quantity: number;
  unit_price: number;
  recurring_price: number;
  attributes: Record<string, string>;
}

export function DealProposalsPanel({
  dealId,
  proposals,
  templates,
  products,
  canEdit,
  hasWhatsappConversation,
}: {
  dealId: string;
  proposals: ProposalRow[];
  templates: ProposalTemplateRow[];
  products: CatalogProductOption[];
  canEdit: boolean;
  hasWhatsappConversation: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [genOpen, setGenOpen] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const [rejectProposalId, setRejectProposalId] = useState<string | null>(null);
  const [lossReason, setLossReason] = useState("");

  const defaultTemplate = templates.find((t) => t.is_default) ?? templates[0] ?? null;
  const [templateId, setTemplateId] = useState<string>(defaultTemplate?.id ?? "");
  const [validityDays, setValidityDays] = useState<number>(
    defaultTemplate?.validity_days ?? DEFAULT_PROPOSAL_TEMPLATE.validity_days,
  );
  const [notes, setNotes] = useState("");
  const [selectedMap, setSelectedMap] = useState<Record<string, SelectedItemState>>({});
  const [searchProduct, setSearchProduct] = useState("");

  const [tplForm, setTplForm] = useState({
    id: defaultTemplate?.id ?? "",
    name: defaultTemplate?.name ?? DEFAULT_PROPOSAL_TEMPLATE.name,
    header_text: defaultTemplate?.header_text ?? DEFAULT_PROPOSAL_TEMPLATE.header_text,
    body_template: defaultTemplate?.body_template ?? DEFAULT_PROPOSAL_TEMPLATE.body_template,
    terms_text: defaultTemplate?.terms_text ?? DEFAULT_PROPOSAL_TEMPLATE.terms_text,
    validity_days: defaultTemplate?.validity_days ?? DEFAULT_PROPOSAL_TEMPLATE.validity_days,
    is_default: true,
  });

  const filteredProducts = useMemo(() => {
    const q = searchProduct.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) =>
      [p.name, p.sku, p.category, p.location].some((v) => v && v.toLowerCase().includes(q)),
    );
  }, [products, searchProduct]);

  const selectedItems = useMemo<ProposalItem[]>(() => Object.values(selectedMap), [selectedMap]);
  const previewTotals = useMemo(() => calculateProposalTotals(selectedItems), [selectedItems]);

  function toggleProduct(p: CatalogProductOption) {
    setSelectedMap((prev) => {
      if (prev[p.id]) {
        const next = { ...prev };
        delete next[p.id];
        return next;
      }
      const isRecurring = p.recurrence === "monthly" || p.recurrence === "yearly";
      return {
        ...prev,
        [p.id]: {
          product_id: p.id,
          name: p.name,
          sku: p.sku,
          category: p.category,
          location: p.location,
          quantity: 1,
          unit_price: isRecurring ? 0 : p.price,
          recurring_price: isRecurring ? p.price : 0,
          attributes: p.attributes,
        },
      };
    });
  }

  function updateItemField(productId: string, field: "quantity" | "unit_price" | "recurring_price", value: number) {
    setSelectedMap((prev) => {
      const cur = prev[productId];
      if (!cur) return prev;
      return {
        ...prev,
        [productId]: {
          ...cur,
          [field]: Number.isFinite(value) ? Math.max(field === "quantity" ? 1 : 0, value) : 0,
        },
      };
    });
  }

  function handleGenerate() {
    start(async () => {
      const res = await generateProposalAction({
        dealId,
        templateId: templateId || null,
        items: selectedItems,
        validityDays,
        notes,
      });
      if (res.ok && res.data) {
        setMsg({
          ok: true,
          text: `Proposta ${res.data.number} (v${res.data.version}) gerada com sucesso.`,
        });
        setGenOpen(false);
        setSelectedMap({});
        setNotes("");
        router.refresh();
      } else {
        setMsg({ ok: false, text: res.ok ? "Falha ao gerar proposta." : res.error });
      }
    });
  }

  function handleDownload(proposalId: string) {
    start(async () => {
      const res = await getProposalDownloadUrlAction(proposalId);
      if (res.ok && res.data) {
        window.open(res.data.url, "_blank", "noopener,noreferrer");
      } else {
        setMsg({ ok: false, text: res.ok ? "Não foi possível obter o link de download." : res.error });
      }
    });
  }

  function handleSendWhatsapp(proposalId: string) {
    start(async () => {
      const res = await sendProposalWhatsappAction({ proposalId });
      if (res.ok) {
        setMsg({ ok: true, text: "Proposta enviada pelo WhatsApp da conversa." });
        router.refresh();
      } else {
        setMsg({ ok: false, text: res.error });
      }
    });
  }

  function handleStatus(proposalId: string, status: "sent" | "accepted" | "rejected", reason?: string) {
    start(async () => {
      const res = await updateProposalStatusAction({
        proposalId,
        status,
        lossReason: reason,
      });
      if (res.ok) {
        const suffix = res.data?.stageMovedTo ? ` Funil atualizado para "${res.data.stageMovedTo}".` : "";
        setMsg({ ok: true, text: `Status atualizado para ${PROPOSAL_STATUS_LABELS[status]}.${suffix}` });
        setRejectProposalId(null);
        setLossReason("");
        router.refresh();
      } else {
        setMsg({ ok: false, text: res.error });
      }
    });
  }

  function handleSaveTemplate() {
    start(async () => {
      const res = await saveProposalTemplateAction({
        id: tplForm.id || undefined,
        name: tplForm.name,
        header_text: tplForm.header_text,
        body_template: tplForm.body_template,
        terms_text: tplForm.terms_text,
        validity_days: tplForm.validity_days,
        is_default: tplForm.is_default,
      });
      if (res.ok) {
        setMsg({ ok: true, text: "Modelo de proposta salvo." });
        setTplOpen(false);
        router.refresh();
      } else {
        setMsg({ ok: false, text: res.error });
      }
    });
  }

  return (
    <section className="card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-brand-600" />
          <h2 className="text-sm font-semibold text-zinc-900">Propostas comerciais</h2>
        </div>
        {canEdit && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-secondary text-xs"
              onClick={() => setTplOpen(true)}
              disabled={pending}
            >
              <Settings2 className="h-3.5 w-3.5" /> Modelo
            </button>
            <button
              type="button"
              className="btn-primary text-xs"
              onClick={() => setGenOpen(true)}
              disabled={pending}
            >
              <Plus className="h-3.5 w-3.5" /> Gerar proposta
            </button>
          </div>
        )}
      </div>

      <Feedback message={msg} onClose={() => setMsg(null)} />

      {proposals.length === 0 ? (
        <p className="text-xs text-zinc-500">
          Nenhuma proposta gerada para este negócio ainda. Clique em <strong>Gerar proposta</strong> para selecionar
          itens do catálogo e emitir o PDF numerado.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-100">
          {proposals.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-zinc-900">
                    {p.number} · v{p.version}
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${PROPOSAL_STATUS_STYLES[p.status]}`}>
                    {PROPOSAL_STATUS_LABELS[p.status]}
                  </span>
                  <span className="font-semibold text-emerald-700">{fmtMoney(p.total_amount)}</span>
                  {Number(p.recurring_amount) > 0 && (
                    <span className="text-zinc-500">+ {fmtMoney(p.recurring_amount)}/mês</span>
                  )}
                </div>
                <div className="text-[11px] text-zinc-500">
                  {Array.isArray(p.items) ? `${p.items.length} item(ns)` : "0 itens"} · Gerada em{" "}
                  {fmtDateTime(p.created_at)}
                  {p.validity_date ? ` · Validade: ${p.validity_date}` : ""}
                </div>
                {p.loss_reason && (
                  <div className="text-[11px] text-red-600">Motivo da recusa: {p.loss_reason}</div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  className="btn-secondary px-2.5 py-1 text-[11px]"
                  disabled={pending}
                  onClick={() => handleDownload(p.id)}
                >
                  <Download className="h-3.5 w-3.5" /> Baixar PDF
                </button>
                {canEdit && hasWhatsappConversation && (
                  <button
                    type="button"
                    className="btn-secondary px-2.5 py-1 text-[11px] text-emerald-700"
                    disabled={pending}
                    onClick={() => handleSendWhatsapp(p.id)}
                  >
                    <Send className="h-3.5 w-3.5" /> Enviar WhatsApp
                  </button>
                )}
                {canEdit && p.status !== "accepted" && (
                  <button
                    type="button"
                    className="btn-secondary px-2.5 py-1 text-[11px] text-emerald-700"
                    disabled={pending}
                    onClick={() => handleStatus(p.id, "accepted")}
                    title="Marcar como aceita"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Aceita
                  </button>
                )}
                {canEdit && p.status !== "rejected" && (
                  <button
                    type="button"
                    className="btn-secondary px-2.5 py-1 text-[11px] text-red-600"
                    disabled={pending}
                    onClick={() => {
                      setRejectProposalId(p.id);
                      setLossReason("");
                    }}
                    title="Marcar como recusada"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Recusada
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Modal: Gerar proposta */}
      <Modal
        open={genOpen}
        onClose={() => setGenOpen(false)}
        title="Gerar proposta comercial (PDF)"
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary text-xs" onClick={() => setGenOpen(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn-primary text-xs"
              disabled={pending || selectedItems.length === 0}
              onClick={handleGenerate}
            >
              {pending ? "Gerando PDF..." : `Gerar PDF (${fmtMoney(previewTotals.totalAmount)})`}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {templates.length > 0 && (
              <Field label="Modelo">
                <select
                  className="input text-xs"
                  value={templateId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setTemplateId(id);
                    const found = templates.find((t) => t.id === id);
                    if (found) setValidityDays(found.validity_days);
                  }}
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Validade (dias)">
              <input
                type="number"
                min={1}
                max={365}
                className="input text-xs"
                value={validityDays}
                onChange={(e) => setValidityDays(Number(e.target.value) || 15)}
              />
            </Field>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-zinc-800">
                Selecione itens do catálogo ({selectedItems.length} selecionado(s))
              </label>
              <input
                type="text"
                className="input w-56 text-xs"
                placeholder="Filtrar por nome, SKU ou local..."
                value={searchProduct}
                onChange={(e) => setSearchProduct(e.target.value)}
              />
            </div>

            {filteredProducts.length === 0 ? (
              <p className="rounded-md border border-dashed border-zinc-200 p-3 text-xs text-zinc-500">
                Nenhum item ativo encontrado no catálogo de produtos e serviços.
              </p>
            ) : (
              <div className="max-h-60 divide-y divide-zinc-100 overflow-y-auto rounded-md border border-zinc-200">
                {filteredProducts.map((p) => {
                  const chosen = selectedMap[p.id];
                  return (
                    <div key={p.id} className="space-y-2 p-2.5 text-xs">
                      <label className="flex cursor-pointer items-start gap-2.5">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={Boolean(chosen)}
                          onChange={() => toggleProduct(p)}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-zinc-900">{p.name}</span>
                            <span className="font-semibold text-zinc-700">{fmtMoney(p.price)}</span>
                          </div>
                          <div className="text-[11px] text-zinc-500">
                            {[p.sku ? `Ref: ${p.sku}` : null, p.category, p.location].filter(Boolean).join(" · ")}
                          </div>
                        </div>
                      </label>

                      {chosen && (
                        <div className="grid grid-cols-3 gap-2 pl-6">
                          <div>
                            <span className="text-[10px] text-zinc-500">Qtd</span>
                            <input
                              type="number"
                              min={1}
                              className="input py-1 text-xs"
                              value={chosen.quantity}
                              onChange={(e) => updateItemField(p.id, "quantity", Number(e.target.value))}
                            />
                          </div>
                          <div>
                            <span className="text-[10px] text-zinc-500">Valor pontual (R$)</span>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              className="input py-1 text-xs"
                              value={chosen.unit_price}
                              onChange={(e) => updateItemField(p.id, "unit_price", Number(e.target.value))}
                            />
                          </div>
                          <div>
                            <span className="text-[10px] text-zinc-500">Recorrente (R$/mês)</span>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              className="input py-1 text-xs"
                              value={chosen.recurring_price}
                              onChange={(e) => updateItemField(p.id, "recurring_price", Number(e.target.value))}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <Field label="Observações adicionais (opcional)">
            <textarea
              className="input min-h-16 text-xs"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Condições negociadas, prazos de entrega ou carência..."
            />
          </Field>

          {selectedItems.length > 0 && (
            <div className="flex flex-wrap items-center justify-between rounded-md bg-zinc-50 px-3 py-2 text-xs">
              <span className="text-zinc-600">{previewTotals.itemsCount} item(ns) na proposta</span>
              <div className="flex items-center gap-3 font-semibold">
                <span className="text-emerald-700">Total: {fmtMoney(previewTotals.totalAmount)}</span>
                {previewTotals.recurringAmount > 0 && (
                  <span className="text-zinc-700">Recorrente: {fmtMoney(previewTotals.recurringAmount)}/mês</span>
                )}
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Modal: Configurar modelo */}
      <Modal
        open={tplOpen}
        onClose={() => setTplOpen(false)}
        title="Modelo de proposta da empresa"
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary text-xs" onClick={() => setTplOpen(false)}>
              Cancelar
            </button>
            <button type="button" className="btn-primary text-xs" disabled={pending} onClick={handleSaveTemplate}>
              Salvar modelo
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nome do modelo" required>
              <input
                className="input text-xs"
                value={tplForm.name}
                onChange={(e) => setTplForm({ ...tplForm, name: e.target.value })}
              />
            </Field>
            <Field label="Validade padrão (dias)">
              <input
                type="number"
                min={1}
                max={365}
                className="input text-xs"
                value={tplForm.validity_days}
                onChange={(e) => setTplForm({ ...tplForm, validity_days: Number(e.target.value) || 15 })}
              />
            </Field>
          </div>
          <Field label="Título do cabeçalho">
            <input
              className="input text-xs"
              value={tplForm.header_text}
              onChange={(e) => setTplForm({ ...tplForm, header_text: e.target.value })}
            />
          </Field>
          <Field
            label="Texto de apresentação"
            hint="Variáveis: {{contato}}, {{empresa}}, {{negocio}}, {{validade}}, {{total}}, {{recorrente}}"
          >
            <textarea
              className="input min-h-20 text-xs"
              value={tplForm.body_template}
              onChange={(e) => setTplForm({ ...tplForm, body_template: e.target.value })}
            />
          </Field>
          <Field label="Condições comerciais">
            <textarea
              className="input min-h-24 text-xs"
              value={tplForm.terms_text}
              onChange={(e) => setTplForm({ ...tplForm, terms_text: e.target.value })}
            />
          </Field>
        </div>
      </Modal>

      {/* Modal: Motivo da recusa */}
      <Modal
        open={Boolean(rejectProposalId)}
        onClose={() => setRejectProposalId(null)}
        title="Recusar proposta"
        footer={
          <>
            <button type="button" className="btn-secondary text-xs" onClick={() => setRejectProposalId(null)}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn-primary bg-red-600 text-xs hover:bg-red-700"
              disabled={pending || !lossReason.trim()}
              onClick={() => rejectProposalId && handleStatus(rejectProposalId, "rejected", lossReason)}
            >
              Confirmar recusa
            </button>
          </>
        }
      >
        <Field label="Motivo da recusa / perda" required>
          <textarea
            className="input min-h-20 text-xs"
            value={lossReason}
            onChange={(e) => setLossReason(e.target.value)}
            placeholder="Ex.: preço acima do orçamento, prazo, escolha de concorrente..."
            required
          />
        </Field>
      </Modal>
    </section>
  );
}
