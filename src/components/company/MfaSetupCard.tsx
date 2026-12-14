"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, KeyRound, Loader2, ShieldCheck, ShieldOff, Copy } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Feedback } from "@/components/ui/Modal";

interface EnrolledFactorSummary {
  id: string;
  friendlyName: string;
  createdAt?: string;
}

interface PendingEnrollState {
  factorId: string;
  qrCodeSrc: string;
  secret: string;
}

function fireMfaAudit(event: "mfa_enrolled" | "mfa_unenrolled") {
  fetch("/api/auth/audit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event }),
  }).catch(() => {});
}

export function MfaSetupCard({ autoHighlight = false }: { autoHighlight?: boolean }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [factors, setFactors] = useState<EnrolledFactorSummary[]>([]);
  const [pendingEnroll, setPendingEnroll] = useState<PendingEnrollState | null>(null);
  const [verifyCode, setVerifyCode] = useState("");
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  async function loadFactors() {
    setLoading(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) {
        setFeedback({ ok: false, text: "Não foi possível consultar os fatores MFA da sua conta." });
        setFactors([]);
      } else {
        const verified = (data?.totp ?? []).map((f) => ({
          id: f.id,
          friendlyName: f.friendly_name || "Aplicativo autenticador (TOTP)",
          createdAt: f.created_at,
        }));
        setFactors(verified);
      }
    } catch {
      setFeedback({ ok: false, text: "Serviço de autenticação indisponível no momento." });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadFactors();
  }, []);

  async function startEnroll() {
    setBusy(true);
    setFeedback(null);
    try {
      const supabase = createClient();
      // Remove eventual fator pendente não verificado para evitar erro de nome duplicado
      const existing = await supabase.auth.mfa.listFactors();
      const unverified = (existing.data?.all ?? []).filter(
        (f) => f.factor_type === "totp" && f.status === "unverified",
      );
      for (const u of unverified) {
        await supabase.auth.mfa.unenroll({ factorId: u.id }).catch(() => {});
      }

      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: `NexusReply-${new Date().toISOString().slice(0, 10)}`,
      });
      if (error || !data?.totp) {
        setFeedback({
          ok: false,
          text:
            error?.message?.toLowerCase().includes("disabled") || error?.status === 422
              ? "O MFA TOTP ainda não está habilitado no servidor de autenticação (GoTrue). Verifique a configuração no RUNBOOK."
              : error?.message || "Não foi possível iniciar a ativação do MFA.",
        });
        setBusy(false);
        return;
      }

      const rawQr = data.totp.qr_code;
      const qrCodeSrc = rawQr.startsWith("data:")
        ? rawQr
        : `data:image/svg+xml;utf-8,${encodeURIComponent(rawQr)}`;

      setPendingEnroll({
        factorId: data.id,
        qrCodeSrc,
        secret: data.totp.secret,
      });
      setVerifyCode("");
    } catch {
      setFeedback({ ok: false, text: "Erro inesperado ao gerar QR Code do autenticador." });
    } finally {
      setBusy(false);
    }
  }

  async function confirmEnroll(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingEnroll) return;
    const code = verifyCode.replace(/\s+/g, "").trim();
    if (code.length < 6) return;

    setBusy(true);
    setFeedback(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: pendingEnroll.factorId,
        code,
      });
      if (error) {
        setFeedback({ ok: false, text: "Código incorreto ou expirado. Confira o aplicativo e tente novamente." });
        setBusy(false);
        return;
      }

      setPendingEnroll(null);
      setVerifyCode("");
      fireMfaAudit("mfa_enrolled");
      setFeedback({ ok: true, text: "MFA (TOTP) ativado com sucesso na sua conta!" });
      await loadFactors();
      router.refresh();
    } catch {
      setFeedback({ ok: false, text: "Falha ao confirmar código TOTP." });
    } finally {
      setBusy(false);
    }
  }

  async function cancelPendingEnroll() {
    if (pendingEnroll) {
      try {
        const supabase = createClient();
        await supabase.auth.mfa.unenroll({ factorId: pendingEnroll.factorId });
      } catch {
        // ignore
      }
    }
    setPendingEnroll(null);
    setVerifyCode("");
  }

  async function handleRemoveFactor() {
    if (!confirmRemoveId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.mfa.unenroll({ factorId: confirmRemoveId });
      if (error) {
        setFeedback({ ok: false, text: error.message || "Não foi possível desativar o MFA." });
        setBusy(false);
        return;
      }
      setConfirmRemoveId(null);
      fireMfaAudit("mfa_unenrolled");
      setFeedback({ ok: true, text: "Autenticação em duas etapas desativada para a sua conta." });
      await loadFactors();
      router.refresh();
    } catch {
      setFeedback({ ok: false, text: "Erro ao remover fator MFA." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      id="mfa-seguranca"
      className={`card space-y-4 p-6 ${autoHighlight ? "border-amber-400 ring-2 ring-amber-200" : ""}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-zinc-900">Autenticação em Duas Etapas (MFA / TOTP)</h3>
            <p className="text-xs text-zinc-500">
              Proteja seu login com Google Authenticator, Authy, 1Password ou aplicativo compatível.
            </p>
          </div>
        </div>

        {!loading && factors.length > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" /> MFA Ativo
          </span>
        )}
      </div>

      <Feedback message={feedback} onClose={() => setFeedback(null)} />

      {loading ? (
        <div className="flex items-center gap-2 py-4 text-xs text-zinc-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Verificando fatores MFA…
        </div>
      ) : pendingEnroll ? (
        <form onSubmit={confirmEnroll} className="space-y-4 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4">
          <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-center">
            <div className="flex flex-col items-center rounded-xl border border-zinc-200 bg-white p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={pendingEnroll.qrCodeSrc}
                alt="QR Code para aplicativo autenticador"
                className="h-40 w-40"
              />
            </div>

            <div className="space-y-3">
              <div className="text-xs text-zinc-700 space-y-1">
                <p className="font-semibold text-zinc-900">1. Escaneie o QR Code no aplicativo autenticador</p>
                <p>Caso prefira digitar manualmente, utilize a chave secreta abaixo:</p>
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 break-all rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-800">
                  {pendingEnroll.secret}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(pendingEnroll.secret).catch(() => {});
                    setFeedback({ ok: true, text: "Chave secreta copiada." });
                  }}
                  className="btn-secondary px-2.5 py-1.5 text-xs"
                  title="Copiar chave secreta"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="space-y-1.5 pt-1">
                <label className="label flex items-center gap-1.5" htmlFor="mfa-enroll-code">
                  <KeyRound className="h-3.5 w-3.5 text-zinc-500" />
                  2. Digite o código de 6 dígitos gerado
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    id="mfa-enroll-code"
                    className="input w-40 text-center font-mono text-sm tracking-widest"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                  />
                  <button
                    type="submit"
                    disabled={busy || verifyCode.length < 6}
                    className="btn-primary text-xs"
                  >
                    {busy ? "Confirmando…" : "Confirmar ativação"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={cancelPendingEnroll}
                    className="btn-secondary text-xs"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          </div>
        </form>
      ) : factors.length > 0 ? (
        <div className="space-y-3">
          {factors.map((f) => (
            <div
              key={f.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/50 p-3 text-xs"
            >
              <div>
                <div className="font-semibold text-zinc-900">{f.friendlyName}</div>
                <div className="text-zinc-500">
                  Fator TOTP verificado{" "}
                  {f.createdAt ? `· ativado em ${new Date(f.createdAt).toLocaleDateString("pt-BR")}` : ""}
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmRemoveId(f.id)}
                className="btn-danger border border-red-200 bg-white text-xs"
              >
                <ShieldOff className="h-3.5 w-3.5" /> Desativar MFA
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-zinc-200 bg-zinc-50/60 p-4">
          <div className="text-xs text-zinc-600">
            Sua conta ainda entra apenas com e-mail/senha ou Google. Ative o TOTP para exigir um código temporário no
            login.
          </div>
          <button type="button" disabled={busy} onClick={startEnroll} className="btn-primary text-xs">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
            Ativar MFA (QR Code)
          </button>
        </div>
      )}

      <ConfirmDialog
        open={confirmRemoveId !== null}
        title="Desativar autenticação em duas etapas?"
        confirmLabel="Desativar MFA"
        danger
        pending={busy}
        onConfirm={handleRemoveFactor}
        onClose={() => setConfirmRemoveId(null)}
      >
        <p>
          Ao desativar seu fator TOTP, o login voltará a solicitar apenas o primeiro fator. Se a empresa exigir MFA
          obrigatório, você precisará ativar um novo autenticador em seguida.
        </p>
      </ConfirmDialog>
    </div>
  );
}
