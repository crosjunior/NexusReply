"use client";

import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import { Badge, Btn, Card, PageHeader, Spinner, fmtDateTime } from "@/components/cms-v2/ui";
import { toast } from "@/lib/cms-v2/store";
import type {
  CsvParsePreviewResult,
  CommitAuthorizedContactsResult,
} from "@/lib/security/authorized-contacts-csv";

interface AuthorizedContactRow {
  id: string;
  empreendimento_id: string;
  empreendimento_nome: string;
  empreendimento_slug: string;
  nome: string;
  razao_ou_fantasia: string | null;
  documento_cpf_cnpj: string | null;
  email: string;
  telefone: string;
  perfil: string;
  unidade_identificacao: string;
  autorizado_chamados: boolean;
  ultima_validacao_otp_em: string | null;
  sessao_confiavel_ate: string | null;
  revogado_em: string | null;
  atualizado_em: string;
}

interface EmpreendimentoOption {
  id: string;
  slug: string;
  nome: string;
}

const SAMPLE_CSV = `empreendimento_slug;unidade_identificacao;razao_ou_fantasia;nome_responsavel;email;whatsapp;perfil;autorizado_chamados;documento_cpf_cnpj
praiamarshopping;Loja 204 - Piso L2;Café Praiamar Ltda;Mariana Souza;mariana@cafepraiamar.com.br;13991002233;responsavel_principal;true;12.345.678/0001-90
praiamarcorporate;Sala 1102 - Torre A;Silva & Associados;Carlos Silva;carlos@silvaadv.com.br;13988776655;proprietario_sala;true;98.765.432/0001-10`;

const PERFIL_LABELS: Record<string, string> = {
  responsavel_principal: "Responsável Principal",
  lojista: "Lojista",
  proprietario_sala: "Proprietário de Sala",
  gerente: "Gerente",
  administracao: "Administração",
};

export default function ContatosAutorizadosPage() {
  const [contacts, setContacts] = useState<AuthorizedContactRow[]>([]);
  const [empreendimentos, setEmpreendimentos] = useState<EmpreendimentoOption[]>([]);
  const [canWrite, setCanWrite] = useState(true);
  const [loading, setLoading] = useState(true);
  const [filterEmpId, setFilterEmpId] = useState("todos");
  const [search, setSearch] = useState("");
  const [revokingId, setRevokingId] = useState<string | null>(null);

  // Importador CSV
  const [csvText, setCsvText] = useState("");
  const [preview, setPreview] = useState<CsvParsePreviewResult | null>(null);
  const [commitSummary, setCommitSummary] = useState<CommitAuthorizedContactsResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [commitLoading, setCommitLoading] = useState(false);

  const loadContacts = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filterEmpId && filterEmpId !== "todos") qs.set("empreendimentoId", filterEmpId);
      if (search.trim()) qs.set("q", search.trim());
      const res = await fetch(`/api/cms/authorized-contacts?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Falha ao carregar contatos autorizados.");
      setContacts(json.contacts ?? []);
      setEmpreendimentos(json.empreendimentos ?? []);
      setCanWrite(json.canWrite !== false);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao carregar contatos.", "error");
    } finally {
      setLoading(false);
    }
  }, [filterEmpId, search]);

  useEffect(() => {
    void loadContacts();
  }, [loadContacts]);

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setPreview(null);
    setCommitSummary(null);
    await runPreview(text);
    e.target.value = "";
  };

  const runPreview = async (overrideText?: string) => {
    const text = (overrideText ?? csvText).trim();
    if (!text) {
      toast("Cole ou selecione um arquivo CSV antes de validar.", "error");
      return;
    }
    setPreviewLoading(true);
    setCommitSummary(null);
    try {
      const res = await fetch("/api/cms/authorized-contacts/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csvText: text, mode: "preview" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Falha ao validar CSV.");
      setPreview(json as CsvParsePreviewResult);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao validar CSV.", "error");
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleCommit = async () => {
    if (!csvText.trim()) return;
    setCommitLoading(true);
    try {
      const res = await fetch("/api/cms/authorized-contacts/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csvText, mode: "commit" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Falha ao importar CSV.");
      setPreview(json as CsvParsePreviewResult);
      setCommitSummary(json.commit as CommitAuthorizedContactsResult);
      toast(
        `Importação concluída: ${json.commit.inserted} novos, ${json.commit.updated} atualizados.`,
        "ok",
      );
      await loadContacts();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao importar CSV.", "error");
    } finally {
      setCommitLoading(false);
    }
  };

  const handleRevoke = async (contact: AuthorizedContactRow) => {
    setRevokingId(contact.id);
    try {
      const res = await fetch(`/api/cms/authorized-contacts/${contact.id}/revoke`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Falha ao revogar acesso.");
      toast(`Acesso revogado imediatamente para ${contact.nome} (${contact.email}).`, "ok");
      setContacts((prev) =>
        prev.map((c) =>
          c.id === contact.id
            ? {
                ...c,
                autorizado_chamados: false,
                revogado_em: json.revogado_em,
                sessao_confiavel_ate: null,
              }
            : c,
        ),
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao revogar acesso.", "error");
    } finally {
      setRevokingId(null);
    }
  };

  const isSessionActive = (iso: string | null) => {
    if (!iso) return false;
    return Date.parse(iso) > Date.now();
  };

  return (
    <>
      <PageHeader
        title="Contatos Autorizados (OTP & Chamados)"
        desc="Importe lojistas, proprietários de salas e gerentes via CSV UTF-8 (delimitador ; ou ,) e revogue acessos em 1 clique."
        crumbs={[{ label: "Painel CMS", to: "/" }, { label: "Contatos Autorizados" }]}
      />

      {canWrite && (
        <Card
          title="Importador CSV de Contatos Autorizados"
          className="mb-6"
          actions={
            <div className="flex flex-wrap gap-2">
              <Btn
                variant="outline"
                size="sm"
                onClick={() => {
                  setCsvText(SAMPLE_CSV);
                  setPreview(null);
                  setCommitSummary(null);
                }}
              >
                Carregar exemplo
              </Btn>
              <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-white px-3 text-sm font-medium text-gray-700 ring-1 ring-gray-300 ring-inset hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-200 dark:ring-gray-700">
                <span>Selecionar .CSV</span>
                <input
                  type="file"
                  accept=".csv,.txt,text/csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>
          }
        >
          <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">
            Cabeçalhos esperados:{" "}
            <code className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] dark:bg-gray-800">
              empreendimento_slug;unidade_identificacao;razao_ou_fantasia;nome_responsavel;email;whatsapp;perfil;autorizado_chamados;documento_cpf_cnpj
            </code>
          </p>
          <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
            Normalização automática: e-mail em minúsculas e WhatsApp em E.164 brasileiro (prefixo{" "}
            <b>55</b>). Se um contato já existente trocar de telefone, sua sessão confiável OTP é
            invalidada imediatamente.
          </p>

          <textarea
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setPreview(null);
              setCommitSummary(null);
            }}
            rows={5}
            placeholder="Cole o conteúdo CSV aqui ou selecione um arquivo acima..."
            className="w-full rounded-xl border border-gray-300 bg-white p-3 font-mono text-xs text-gray-800 focus:border-brand-400 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
          />

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Btn variant="outline" onClick={() => runPreview()} disabled={previewLoading || !csvText.trim()}>
              {previewLoading ? "Validando..." : "Validar Prévia"}
            </Btn>
            {preview && preview.validRows.length > 0 && (
              <Btn onClick={handleCommit} disabled={commitLoading}>
                {commitLoading
                  ? "Importando..."
                  : `Confirmar Importação (${preview.validRows.length} válidas)`}
              </Btn>
            )}
            {preview && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge color="success">{preview.validRows.length} válidas</Badge>
                {preview.errorRows.length > 0 && (
                  <Badge color="error">{preview.errorRows.length} com erro (isoladas)</Badge>
                )}
                <span className="text-gray-400">Delimitador: &quot;{preview.delimiter}&quot;</span>
              </div>
            )}
          </div>

          {commitSummary && (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
              <b>Importação concluída:</b> {commitSummary.inserted} inseridos ·{" "}
              {commitSummary.updated} atualizados ·{" "}
              {commitSummary.sessionsInvalidated} sessões OTP invalidadas por troca de telefone ou revogação.
              {commitSummary.failed.length > 0 && (
                <span className="ms-2 text-red-600 dark:text-red-400">
                  ({commitSummary.failed.length} falhas no banco)
                </span>
              )}
            </div>
          )}

          {preview && (preview.validRows.length > 0 || preview.errorRows.length > 0) && (
            <div className="mt-4 space-y-4">
              {preview.errorRows.length > 0 && (
                <div className="rounded-xl border border-red-200 bg-red-50/70 p-3 dark:border-red-900/50 dark:bg-red-950/20">
                  <p className="mb-2 text-xs font-semibold text-red-700 dark:text-red-300">
                    Linhas com erro (não bloqueiam o lote válido):
                  </p>
                  <div className="max-h-48 overflow-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-red-600 dark:text-red-400">
                          <th className="py-1 pe-3">Linha</th>
                          <th className="py-1 pe-3">E-mail / WhatsApp</th>
                          <th className="py-1">Motivo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.errorRows.map((errRow) => (
                          <tr
                            key={errRow.lineNumber}
                            className="border-t border-red-200/60 dark:border-red-900/40"
                          >
                            <td className="py-1.5 pe-3 font-mono">#{errRow.lineNumber}</td>
                            <td className="py-1.5 pe-3 font-mono">
                              {errRow.raw.email || "—"} / {errRow.raw.whatsapp || "—"}
                            </td>
                            <td className="py-1.5 text-red-700 dark:text-red-300">
                              {errRow.errors.join("; ")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {preview.validRows.length > 0 && (
                <div className="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
                  <p className="mb-2 text-xs font-semibold text-gray-700 dark:text-gray-300">
                    Prévia das linhas válidas normalizadas ({preview.validRows.length}):
                  </p>
                  <div className="max-h-60 overflow-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-gray-500 dark:text-gray-400">
                          <th className="py-1 pe-2">Empreendimento</th>
                          <th className="py-1 pe-2">Unidade</th>
                          <th className="py-1 pe-2">Responsável</th>
                          <th className="py-1 pe-2">E-mail</th>
                          <th className="py-1 pe-2">WhatsApp E.164</th>
                          <th className="py-1">Perfil</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.validRows.slice(0, 50).map((row) => (
                          <tr
                            key={`${row.lineNumber}-${row.email}`}
                            className="border-t border-gray-100 dark:border-gray-800"
                          >
                            <td className="py-1.5 pe-2">{row.empreendimento_nome}</td>
                            <td className="py-1.5 pe-2">{row.unidade_identificacao}</td>
                            <td className="py-1.5 pe-2 font-medium">{row.nome}</td>
                            <td className="py-1.5 pe-2 font-mono">{row.email}</td>
                            <td className="py-1.5 pe-2 font-mono text-emerald-700 dark:text-emerald-400">
                              {row.whatsapp}
                            </td>
                            <td className="py-1.5">
                              {PERFIL_LABELS[row.perfil] ?? row.perfil}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      <Card
        title={`Contatos Cadastrados (${contacts.length})`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterEmpId}
              onChange={(e) => setFilterEmpId(e.target.value)}
              aria-label="Filtrar empreendimento"
              className="h-9 rounded-lg border border-gray-300 bg-white px-2.5 text-sm text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
            >
              <option value="todos">Todos os empreendimentos</option>
              {empreendimentos.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome}
                </option>
              ))}
            </select>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar nome, e-mail, loja..."
              className="h-9 w-56 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
            />
          </div>
        }
      >
        {loading ? (
          <Spinner />
        ) : contacts.length === 0 ? (
          <p className="text-sm text-gray-500">
            Nenhum contato autorizado encontrado para os filtros selecionados.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-sm">
              <thead>
                <tr className="text-left text-gray-500 dark:text-gray-400">
                  <th className="py-2 pe-3 font-medium">Responsável / Razão</th>
                  <th className="py-2 pe-3 font-medium">Empreendimento & Unidade</th>
                  <th className="py-2 pe-3 font-medium">E-mail & WhatsApp</th>
                  <th className="py-2 pe-3 font-medium">Perfil</th>
                  <th className="py-2 pe-3 font-medium">Status</th>
                  <th className="py-2 text-right font-medium">Ação</th>
                </tr>
              </thead>
              <tbody>
                {contacts.map((c) => {
                  const activeSession = isSessionActive(c.sessao_confiavel_ate);
                  return (
                    <tr
                      key={c.id}
                      className="border-t border-gray-100 align-top dark:border-gray-800"
                    >
                      <td className="py-3 pe-3">
                        <p className="font-medium text-gray-800 dark:text-white/90">{c.nome}</p>
                        {c.razao_ou_fantasia && (
                          <p className="text-xs text-gray-500">{c.razao_ou_fantasia}</p>
                        )}
                      </td>
                      <td className="py-3 pe-3">
                        <p className="font-medium text-gray-700 dark:text-gray-200">
                          {c.empreendimento_nome}
                        </p>
                        <p className="text-xs text-gray-500">{c.unidade_identificacao}</p>
                      </td>
                      <td className="py-3 pe-3 font-mono text-xs">
                        <p className="text-gray-800 dark:text-gray-200">{c.email}</p>
                        <p className="text-gray-500">{c.telefone}</p>
                      </td>
                      <td className="py-3 pe-3 text-xs text-gray-600 dark:text-gray-300">
                        {PERFIL_LABELS[c.perfil] ?? c.perfil}
                      </td>
                      <td className="py-3 pe-3">
                        <div className="flex flex-col items-start gap-1">
                          {c.autorizado_chamados ? (
                            <Badge color="success">Autorizado</Badge>
                          ) : (
                            <Badge color="error">Revogado</Badge>
                          )}
                          {activeSession && (
                            <Badge color="brand">Sessão OTP ativa</Badge>
                          )}
                          {c.revogado_em && (
                            <span className="text-[11px] text-gray-400">
                              Revogado em {fmtDateTime(c.revogado_em)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 text-right">
                        {canWrite && c.autorizado_chamados ? (
                          <Btn
                            variant="danger"
                            size="sm"
                            disabled={revokingId === c.id}
                            onClick={() => handleRevoke(c)}
                          >
                            {revokingId === c.id ? "Revogando..." : "Revogar Acesso"}
                          </Btn>
                        ) : (
                          <span className="text-xs text-gray-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
