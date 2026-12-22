"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Check, ClipboardList, Loader2, Trash2 } from "lucide-react";
import {
  deleteChannelFormTriggerAction,
  upsertChannelFormTriggerAction,
} from "@/app/app/forms/actions";
import {
  DELIVERY_MODE_LABELS,
  TRIGGER_TYPE_LABELS,
  type ChannelFormTriggerRecord,
  type FormDeliveryMode,
  type FormTriggerType,
} from "@/lib/forms/types";

export interface FormOptionItem {
  id: string;
  title: string;
  slug: string;
  is_active: boolean;
}

/**
 * Configuração de envio automático de Formulário dentro de cada Canal (WhatsApp, Instagram, Webchat).
 * Define qual formulário disparar, em qual gatilho e se envia como:
 * - Perguntas em bloco único (espaçadas)
 * - Perguntas passo a passo
 * - Link para página do formulário
 */
export function ChannelFormTriggerCard({
  channel,
  accountId,
  forms,
  initialTriggers,
}: {
  channel: "whatsapp" | "instagram" | "webchat";
  accountId: string;
  forms: FormOptionItem[];
  initialTriggers: ChannelFormTriggerRecord[];
}) {
  const existing = initialTriggers.find(
    (t) => t.channel === channel && t.account_id === accountId,
  );

  const [formId, setFormId] = useState(existing?.form_id ?? forms[0]?.id ?? "");
  const [triggerType, setTriggerType] = useState<FormTriggerType>(
    existing?.trigger_type ?? "meeting_accepted",
  );
  const [deliveryMode, setDeliveryMode] = useState<FormDeliveryMode>(
    existing?.delivery_mode ?? "block",
  );
  const [keywords, setKeywords] = useState((existing?.trigger_keywords ?? []).join(", "));
  const [introMessage, setIntroMessage] = useState(existing?.intro_message ?? "");
  const [isActive, setIsActive] = useState(existing?.is_active ?? false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const handleSave = () => {
    setError(null);
    setSaved(false);
    if (!formId) {
      setError("Selecione um formulário.");
      return;
    }
    start(async () => {
      const res = await upsertChannelFormTriggerAction({
        channel,
        account_id: accountId,
        form_id: formId,
        trigger_type: triggerType,
        trigger_keywords:
          triggerType === "keyword"
            ? keywords
                .split(",")
                .map((k) => k.trim())
                .filter(Boolean)
            : [],
        delivery_mode: deliveryMode,
        is_active: isActive,
        intro_message: introMessage.trim() || null,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    });
  };

  const handleDelete = () => {
    if (!existing) return;
    start(async () => {
      const res = await deleteChannelFormTriggerAction(existing.id);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setIsActive(false);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    });
  };

  return (
    <div className="space-y-3 rounded-xl border border-cyan-200/70 bg-cyan-50/40 p-4 dark:border-cyan-500/20 dark:bg-cyan-500/5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardList className="h-4 w-4 text-brand-600 dark:text-cyan-electric" />
          <div>
            <h4 className="text-xs font-bold text-navy-900 dark:text-white">
              Formulário Automático do Canal
            </h4>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              Define qual formulário enviar neste canal, quando disparar e em qual formato.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/app/forms"
            className="text-[11px] font-semibold text-brand-600 hover:underline dark:text-cyan-electric"
          >
            Gerenciar formulários →
          </Link>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="accent-brand-600"
            />
            {isActive ? "Ativo" : "Desativado"}
          </label>
        </div>
      </div>

      {forms.length === 0 ? (
        <p className="text-[11px] text-gray-500">
          Nenhum formulário cadastrado ainda.{" "}
          <Link href="/app/forms" className="font-semibold text-brand-600 underline">
            Criar primeiro formulário
          </Link>
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-3 text-xs">
          <label className="space-y-1">
            <span className="text-[10px] font-semibold uppercase text-gray-500">Formulário</span>
            <select
              value={formId}
              onChange={(e) => setFormId(e.target.value)}
              className="input w-full py-2 text-xs"
            >
              {forms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.title} {!f.is_active ? "(inativo)" : ""}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[10px] font-semibold uppercase text-gray-500">Gatilho</span>
            <select
              value={triggerType}
              onChange={(e) => setTriggerType(e.target.value as FormTriggerType)}
              className="input w-full py-2 text-xs"
            >
              {Object.entries(TRIGGER_TYPE_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[10px] font-semibold uppercase text-gray-500">
              Modo de Envio no Canal
            </span>
            <select
              value={deliveryMode}
              onChange={(e) => setDeliveryMode(e.target.value as FormDeliveryMode)}
              className="input w-full py-2 text-xs"
            >
              {Object.entries(DELIVERY_MODE_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {triggerType === "keyword" && forms.length > 0 && (
        <label className="block space-y-1 text-xs">
          <span className="text-[10px] font-semibold uppercase text-gray-500">
            Palavras-chave (separadas por vírgula)
          </span>
          <input
            type="text"
            value={keywords}
            onChange={(e) => setKeywords(e.target.value)}
            placeholder="Ex.: agendar, reunião, proposta, marcar conversa"
            className="input w-full py-2 text-xs"
          />
        </label>
      )}

      {forms.length > 0 && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="flex-1 space-y-1 text-xs">
            <span className="text-[10px] font-semibold uppercase text-gray-500">
              Mensagem de abertura (opcional)
            </span>
            <input
              type="text"
              value={introMessage}
              onChange={(e) => setIntroMessage(e.target.value)}
              placeholder="Ex.: Ótimo! Para confirmarmos sua reunião, informe os dados abaixo:"
              className="input w-full py-2 text-xs"
            />
          </label>
          <div className="flex items-center gap-2">
            {existing && (
              <button
                type="button"
                disabled={pending}
                onClick={handleDelete}
                className="rounded-xl border border-error-200 bg-error-50 px-2.5 py-2 text-[11px] font-semibold text-error-700 hover:bg-error-100"
                title="Remover gatilho"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              disabled={pending}
              onClick={handleSave}
              className="btn-navy px-3.5 py-2 text-xs whitespace-nowrap"
            >
              {pending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : saved ? (
                <>
                  <Check className="h-3.5 w-3.5" /> Salvo
                </>
              ) : (
                "Salvar gatilho"
              )}
            </button>
          </div>
        </div>
      )}

      {error && <p className="text-[11px] font-medium text-error-600">{error}</p>}
    </div>
  );
}
