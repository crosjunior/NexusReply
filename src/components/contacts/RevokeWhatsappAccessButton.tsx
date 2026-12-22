"use client";

import { useState, useTransition } from "react";
import { ShieldOff, ShieldAlert, Loader2, CheckCircle2 } from "lucide-react";
import { revokeWhatsappAccessAction } from "@/app/app/contacts/actions";
import { useConfirm } from "@/context/ConfirmContext";

export function RevokeWhatsappAccessButton({
  contactId,
  contactName,
  waTrustedUntil,
  waRevokedAt,
  compact = false,
  onRevoked,
}: {
  contactId: string;
  contactName?: string | null;
  waTrustedUntil?: string | null;
  waRevokedAt?: string | null;
  compact?: boolean;
  onRevoked?: (revokedAt: string) => void;
}) {
  const confirmDialog = useConfirm();
  const [isPending, startTransition] = useTransition();
  const [localRevokedAt, setLocalRevokedAt] = useState<string | null>(waRevokedAt ?? null);
  const [localTrustedUntil, setLocalTrustedUntil] = useState<string | null>(waTrustedUntil ?? null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const isTrustedNow =
    Boolean(localTrustedUntil) &&
    new Date(localTrustedUntil!).getTime() > Date.now() &&
    (!localRevokedAt || new Date(localRevokedAt).getTime() < new Date(localTrustedUntil!).getTime());

  const handleRevoke = async () => {
    const ok = await confirmDialog({
      title: "Revogar acesso WhatsApp?",
      description: `A sessão confiável de ${contactName || "este contato"} será derrubada imediatamente, impedindo novos chamados ou consultas pelo WhatsApp pessoal até nova validação.`,
      confirmLabel: "Revogar Acesso",
      danger: true,
    });
    if (!ok) return;

    setErrMsg(null);
    setDoneMsg(null);
    startTransition(async () => {
      const res = await revokeWhatsappAccessAction(contactId);
      if (!res.ok) {
        setErrMsg(res.error ?? "Erro ao revogar acesso.");
        return;
      }
      const ts = res.revokedAt ?? new Date().toISOString();
      setLocalRevokedAt(ts);
      setLocalTrustedUntil(null);
      setDoneMsg("Acesso revogado");
      onRevoked?.(ts);
    });
  };

  if (compact) {
    return (
      <button
        type="button"
        disabled={isPending}
        onClick={handleRevoke}
        title={isTrustedNow ? "Revogar acesso WhatsApp (sessão ativa)" : "Revogar acesso WhatsApp"}
        aria-label={isTrustedNow ? "Revogar acesso WhatsApp (sessão ativa)" : "Revogar acesso WhatsApp"}
        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition disabled:opacity-50 ${
          isTrustedNow
            ? "border-red-300 bg-red-50 text-red-700 hover:bg-red-100"
            : "border-zinc-200 bg-white text-zinc-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
        }`}
      >
        {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldOff className="h-4 w-4" />}
      </button>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={isPending}
          onClick={handleRevoke}
          className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-50"
        >
          {isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldOff className="h-3.5 w-3.5" />}
          Revogar Acesso WhatsApp
        </button>
        {localRevokedAt && !isTrustedNow && (
          <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700 border border-red-200">
            <ShieldAlert className="h-3 w-3" />
            Revogado em {new Date(localRevokedAt).toLocaleString("pt-BR")}
          </span>
        )}
        {isTrustedNow && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 border border-emerald-200">
            Sessão confiável até {new Date(localTrustedUntil!).toLocaleString("pt-BR")}
          </span>
        )}
      </div>
      {doneMsg && (
        <p className="flex items-center gap-1 text-[11px] text-emerald-700">
          <CheckCircle2 className="h-3 w-3" /> {doneMsg}
        </p>
      )}
      {errMsg && <p className="text-[11px] text-red-600">{errMsg}</p>}
    </div>
  );
}
