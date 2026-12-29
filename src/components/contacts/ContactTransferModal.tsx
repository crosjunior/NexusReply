"use client";

import { useMemo, useState } from "react";
import { ArrowRightLeft, Search, UserCheck, Building2, Phone, Mail, X, Loader2 } from "lucide-react";
import { transferContactAction, type CrmContact } from "@/app/app/contacts/actions";

export interface TransferMemberOption {
  user_id: string;
  display_name: string | null;
  email: string | null;
  job_title?: string | null;
}

interface ContactTransferModalProps {
  contact: Pick<
    CrmContact,
    "id" | "name" | "username" | "email" | "phone_number" | "company" | "owner_user_id" | "responsible" | "lead_status"
  >;
  teamMembers: TransferMemberOption[];
  onClose: () => void;
  onSuccess: (updated: CrmContact, movedSummary?: { moved_deals_count: number; moved_conversations_count: number; moved_activities_count: number }) => void;
}

function initialsOf(label: string) {
  return label
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

/**
 * Modal de transferência exclusiva para Admin, Diretor e Gerente Comercial.
 * - Exibe resumo do lead/contato.
 * - Exibe o responsável atual SOMENTE quando o lead já tiver dono (`owner_user_id`).
 * - Campo de pesquisa (combobox) de profissionais ativos de destino.
 * - Justificativa obrigatória gravada no histórico permanente.
 */
export function ContactTransferModal({
  contact,
  teamMembers,
  onClose,
  onSuccess,
}: ContactTransferModalProps) {
  const [search, setSearch] = useState("");
  const [targetId, setTargetId] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasCurrentOwner = Boolean(contact.owner_user_id);
  const currentOwnerMember = useMemo(
    () => teamMembers.find((m) => m.user_id === contact.owner_user_id) ?? null,
    [teamMembers, contact.owner_user_id],
  );
  const currentOwnerName =
    currentOwnerMember?.display_name || currentOwnerMember?.email || contact.responsible || "";

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return teamMembers.filter((m) => {
      if (hasCurrentOwner && m.user_id === contact.owner_user_id) return false;
      if (!q) return true;
      const hay = [m.display_name, m.email, m.job_title].filter(Boolean).join(" ").toLowerCase();
      return hay.includes(q);
    });
  }, [teamMembers, search, hasCurrentOwner, contact.owner_user_id]);

  const selectedMember = teamMembers.find((m) => m.user_id === targetId) ?? null;
  const contactLabel = contact.name || (contact.username ? `@${contact.username}` : contact.phone_number) || "Contato";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetId) {
      setError("Selecione o profissional que assumirá o lead/contato.");
      return;
    }
    if (reason.trim().length < 5) {
      setError("Informe uma justificativa com pelo menos 5 caracteres.");
      return;
    }
    setError(null);
    setSubmitting(true);
    const res = await transferContactAction(contact.id, targetId, reason.trim());
    setSubmitting(false);
    if (!res.ok || !res.contact) {
      setError(res.error || "Não foi possível transferir o contato.");
      return;
    }
    onSuccess(res.contact, res.moved);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl dark:border-gray-800 dark:bg-charcoal-900">
        <div className="flex items-center justify-between border-b border-cyan-electric/25 bg-navy-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-cyan-electric">
              <ArrowRightLeft className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-white">
                {hasCurrentOwner ? "Transferir Lead / Contato" : "Atribuir Responsável"}
              </h3>
              <p className="text-[11px] text-white/75">
                Histórico de conversas, negócios abertos e tarefas pendentes vão junto.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-white/70 transition hover:bg-white/10 hover:text-white"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5 text-xs">
          {/* Resumo do Lead */}
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-3.5 dark:border-gray-700 dark:bg-charcoal-950">
            <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
              Lead / Contato selecionado
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-navy-900 dark:text-white">{contactLabel}</div>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-gray-600 dark:text-gray-300">
                  {contact.company && (
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="h-3 w-3" /> {contact.company}
                    </span>
                  )}
                  {contact.phone_number && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="h-3 w-3" /> {contact.phone_number}
                    </span>
                  )}
                  {contact.email && (
                    <span className="inline-flex items-center gap-1">
                      <Mail className="h-3 w-3" /> {contact.email}
                    </span>
                  )}
                </div>
              </div>
              {contact.lead_status && (
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-semibold uppercase text-gray-700 ring-1 ring-gray-200 dark:bg-charcoal-800 dark:text-gray-200 dark:ring-gray-700">
                  {contact.lead_status}
                </span>
              )}
            </div>
          </div>

          {/* Responsável atual — exibido SOMENTE se o lead já tiver dono */}
          {hasCurrentOwner && (
            <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 dark:border-amber-500/30 dark:bg-amber-500/10">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-200/70 text-[11px] font-bold text-amber-900">
                  {initialsOf(currentOwnerName || "R")}
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                    Responsável atual
                  </div>
                  <div className="font-semibold text-gray-900 dark:text-white">
                    {currentOwnerName}
                    {currentOwnerMember?.job_title && (
                      <span className="font-normal text-gray-600 dark:text-gray-300">
                        {" "}· {currentOwnerMember.job_title}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Pesquisa / Combobox de profissionais de destino */}
          <div className="space-y-1.5">
            <label className="block font-semibold text-gray-700 dark:text-gray-200">
              {hasCurrentOwner ? "Transferir para qual profissional? *" : "Selecione o responsável pelo lead *"}
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Pesquisar por nome, e-mail ou cargo..."
                className="input w-full pl-9 text-xs"
              />
            </div>
            <div className="max-h-44 overflow-y-auto rounded-xl border border-gray-200 bg-white divide-y divide-gray-100 dark:border-gray-700 dark:bg-charcoal-950 dark:divide-gray-800">
              {filteredMembers.length === 0 ? (
                <div className="px-3 py-4 text-center text-gray-500">
                  Nenhum profissional encontrado para &ldquo;{search}&rdquo;.
                </div>
              ) : (
                filteredMembers.map((m) => {
                  const mName = m.display_name || m.email || m.user_id;
                  const active = m.user_id === targetId;
                  return (
                    <button
                      key={m.user_id}
                      type="button"
                      onClick={() => setTargetId(m.user_id)}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition ${
                        active
                          ? "bg-brand-50 text-brand-900 dark:bg-brand-500/15 dark:text-white"
                          : "hover:bg-gray-50 dark:hover:bg-white/5"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                            active ? "bg-brand-600 text-white" : "bg-gray-200 text-gray-700 dark:bg-charcoal-800 dark:text-gray-200"
                          }`}
                        >
                          {initialsOf(mName)}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{mName}</div>
                          <div className="truncate text-[11px] text-gray-500 dark:text-gray-400">
                            {[m.job_title, m.email].filter(Boolean).join(" · ")}
                          </div>
                        </div>
                      </div>
                      {active && <UserCheck className="h-4 w-4 shrink-0 text-brand-600" />}
                    </button>
                  );
                })
              )}
            </div>
            {selectedMember && (
              <p className="text-[11px] font-medium text-brand-700 dark:text-cyan-electric">
                Novo responsável selecionado: {selectedMember.display_name || selectedMember.email}
              </p>
            )}
          </div>

          {/* Justificativa obrigatória */}
          <label className="block space-y-1">
            <span className="font-semibold text-gray-700 dark:text-gray-200">
              Justificativa da transferência *
            </span>
            <textarea
              required
              minLength={5}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ex.: Redistribuição de carteira, férias do executivo, especialista no segmento da marca..."
              className="input w-full resize-none text-xs"
            />
          </label>

          {error && (
            <div role="alert" className="rounded-lg border border-error-200 bg-error-50 px-3 py-2 font-medium text-error-700">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-gray-100 pt-3 dark:border-gray-800">
            <button type="button" onClick={onClose} className="btn-secondary text-xs">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || !targetId || reason.trim().length < 5}
              className="btn-primary inline-flex items-center gap-1.5 text-xs disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {hasCurrentOwner ? "Confirmar transferência" : "Confirmar atribuição"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
