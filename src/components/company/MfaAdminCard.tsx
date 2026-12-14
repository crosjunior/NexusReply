"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Lock, RotateCcw, ShieldAlert, ShieldCheck } from "lucide-react";
import { resetMemberMfaAction, setWorkspaceMfaRequirementAction } from "@/app/app/company/mfa-actions";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

interface MfaMemberSummary {
  user_id: string;
  email: string | null;
  display_name: string | null;
  access_profile: string;
  status: string;
}

export function MfaAdminCard({
  initialEnabled,
  isCompanyAdmin,
  currentUserId,
  members,
  onFeedback,
}: {
  initialEnabled: boolean;
  isCompanyAdmin: boolean;
  currentUserId: string;
  members: MfaMemberSummary[];
  onFeedback: (msg: { ok: boolean; text: string } | null) => void;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [pending, start] = useTransition();
  const [resetTarget, setResetTarget] = useState<MfaMemberSummary | null>(null);

  function toggleRequirement() {
    if (!isCompanyAdmin) return;
    onFeedback(null);
    const next = !enabled;
    start(async () => {
      const res = await setWorkspaceMfaRequirementAction(next);
      if (!res.ok) {
        onFeedback({ ok: false, text: res.error });
        return;
      }
      setEnabled(next);
      onFeedback({
        ok: true,
        text: next
          ? "MFA obrigatório ativado para todos os usuários desta empresa."
          : "Exigência obrigatória de MFA desativada nesta empresa.",
      });
      router.refresh();
    });
  }

  function handleResetMember() {
    if (!resetTarget) return;
    onFeedback(null);
    start(async () => {
      const res = await resetMemberMfaAction(resetTarget.user_id);
      if (!res.ok) {
        onFeedback({ ok: false, text: res.error });
        setResetTarget(null);
        return;
      }
      setResetTarget(null);
      onFeedback({
        ok: true,
        text: res.message || "Fatores MFA do membro resetados.",
      });
      router.refresh();
    });
  }

  const resettableMembers = members.filter((m) => m.user_id !== currentUserId && m.status !== "removed");

  return (
    <div className="card space-y-4 p-5 lg:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-brand-600" />
            <h2 className="text-sm font-bold text-zinc-900">Segurança de Acesso & MFA Obrigatório</h2>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                enabled ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-600"
              }`}
            >
              {enabled ? "Obrigatório" : "Opcional"}
            </span>
          </div>
          <p className="text-xs text-zinc-500">
            Quando ativado, todos os usuários desta empresa precisarão cadastrar um aplicativo autenticador (TOTP) para
            acessar os módulos. Quem ativou MFA voluntariamente sempre informa o código no login.
          </p>
        </div>

        <button
          type="button"
          disabled={!isCompanyAdmin || pending}
          onClick={toggleRequirement}
          className={`shrink-0 text-xs ${enabled ? "btn-secondary" : "btn-primary"}`}
        >
          <Lock className="h-3.5 w-3.5" />
          {pending ? "Salvando…" : enabled ? "Desativar exigência" : "Exigir MFA para todos"}
        </button>
      </div>

      <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <div>
          <strong>Salvaguarda:</strong> você só consegue ligar a exigência de MFA após ativar e verificar o seu próprio
          autenticador na aba <strong>Meu Perfil</strong>. Em caso de perda de celular, outro Administrador pode resetar
          o fator abaixo (ou via comando CLI documentado no RUNBOOK).
        </div>
      </div>

      {isCompanyAdmin && resettableMembers.length > 0 && (
        <div className="space-y-2 border-t border-zinc-100 pt-3">
          <div className="text-xs font-semibold text-zinc-700">Recuperação de MFA de membros</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {resettableMembers.map((m) => (
              <div
                key={m.user_id}
                className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-zinc-900">
                    {m.display_name || m.email || m.user_id.slice(0, 8)}
                  </div>
                  <div className="truncate text-[11px] text-zinc-500">
                    {m.email || "Sem e-mail"} · {m.access_profile}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setResetTarget(m)}
                  className="btn-secondary shrink-0 px-2.5 py-1 text-[11px]"
                  title="Remover fatores MFA deste usuário em caso de perda de dispositivo"
                >
                  <RotateCcw className="h-3 w-3" /> Resetar MFA
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={resetTarget !== null}
        title="Resetar MFA do membro?"
        confirmLabel="Confirmar reset de MFA"
        danger
        pending={pending}
        onConfirm={handleResetMember}
        onClose={() => setResetTarget(null)}
      >
        <p>
          Todos os fatores TOTP de{" "}
          <strong className="text-zinc-900">
            {resetTarget?.display_name || resetTarget?.email || resetTarget?.user_id}
          </strong>{" "}
          serão removidos e a ação ficará registrada na trilha de auditoria. O membro poderá configurar um novo
          autenticador no próximo acesso.
        </p>
      </ConfirmDialog>
    </div>
  );
}
