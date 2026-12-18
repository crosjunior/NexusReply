"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

interface AccessRequestPreview {
  id: string;
  empreendimentoNome: string;
  nome: string;
  email: string;
  telefoneMascarado: string;
  unidadeIdentificacao: string;
  perfilSolicitado: string;
  status: "pendente" | "aprovada" | "recusada" | "expirada";
  expirado: boolean;
  criadoEm: string;
}

export default function AccessApprovalPage() {
  const params = useParams<{ token: string }>();
  const token = typeof params?.token === "string" ? params.token : "";

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [request, setRequest] = useState<AccessRequestPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultStatus, setResultStatus] = useState<"aprovada" | "recusada" | null>(null);

  useEffect(() => {
    if (!token) {
      setError("Link de aprovação inválido.");
      setLoading(false);
      return;
    }
    let active = true;
    (async () => {
      try {
        const res = await fetch(
          `/api/public/access-approval?token=${encodeURIComponent(token)}`,
          { cache: "no-store" },
        );
        const json = (await res.json()) as {
          request?: AccessRequestPreview;
          error?: string;
        };
        if (!active) return;
        if (!res.ok || !json.request) {
          setError(json.error ?? "Solicitação não encontrada ou link expirado.");
        } else {
          setRequest(json.request);
        }
      } catch {
        if (active) setError("Não foi possível carregar os dados da solicitação.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  async function handleDecision(action: "approve" | "reject") {
    if (!token || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/public/access-approval", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, action }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        status?: "aprovada" | "recusada";
        error?: string;
      };
      if (!res.ok || !json.ok || !json.status) {
        setError(json.error ?? "Não foi possível registrar sua decisão.");
      } else {
        setResultStatus(json.status);
        setRequest((prev) => (prev ? { ...prev, status: json.status! } : prev));
      }
    } catch {
      setError("Erro de conexão ao processar sua decisão.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-600">
            Aprovação Delegada de Acesso
          </p>
          <h1 className="mt-1 text-xl font-bold text-slate-900">
            Solicitação para Central de Chamados
          </h1>
          {request?.empreendimentoNome && (
            <p className="mt-1 text-sm text-slate-500">{request.empreendimentoNome}</p>
          )}
        </div>

        {loading && (
          <div className="py-8 text-center text-sm text-slate-500">
            Carregando solicitação...
          </div>
        )}

        {!loading && error && !request && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        )}

        {!loading && request && (
          <div className="space-y-5">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Solicitante</span>
                <span className="font-medium text-slate-900 text-right">{request.nome}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">E-mail</span>
                <span className="font-medium text-slate-900 text-right break-all">
                  {request.email}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Telefone</span>
                <span className="font-medium text-slate-900 text-right">
                  {request.telefoneMascarado}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Unidade / Loja / Sala</span>
                <span className="font-semibold text-slate-900 text-right">
                  {request.unidadeIdentificacao}
                </span>
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                {error}
              </div>
            )}

            {resultStatus === "aprovada" || request.status === "aprovada" ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                <strong>Acesso aprovado!</strong> O solicitante foi autorizado a abrir e consultar
                chamados para <strong>{request.unidadeIdentificacao}</strong> e será notificado
                automaticamente.
              </div>
            ) : resultStatus === "recusada" || request.status === "recusada" ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                <strong>Solicitação recusada.</strong> O acesso não foi liberado.
              </div>
            ) : request.status === "expirada" || request.expirado ? (
              <div className="rounded-xl border border-slate-200 bg-slate-100 p-4 text-sm text-slate-700">
                Este link de aprovação expirou (validade de 24 horas). Peça ao solicitante para
                enviar uma nova solicitação ou aprove pelo painel administrativo.
              </div>
            ) : (
              <div className="flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDecision("approve")}
                  className="flex-1 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
                >
                  {submitting ? "Processando..." : "Aprovar em 1 clique"}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDecision("reject")}
                  className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
                >
                  Recusar
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
