"use client";

import { useState, useTransition } from "react";
import { Copy, Film, KeyRound, Plus, RefreshCw, Trash2, Webhook } from "lucide-react";
import { Feedback, Field, Modal } from "@/components/ui/Modal";
import { useConfirm } from "@/context/ConfirmContext";
import {
  createIntegracaoSyncAction,
  deleteIntegracaoSyncAction,
  deleteProgramacaoDinamicaAction,
  rotateIntegracaoSecretAction,
  saveProgramacaoDinamicaAction,
} from "@/app/app/cms/actions";
import { computeDateStatusBadge } from "@/lib/cms/dates";
import type { IntegracaoColecao, IntegracaoSyncRow, ProgramacaoDinamicaRow } from "@/lib/cms/types";

export function CmsProgrammingWebhooksTab({
  empreendimentoId,
  appBaseUrl,
  programacao,
  integracoes,
}: {
  empreendimentoId: string;
  appBaseUrl: string;
  programacao: ProgramacaoDinamicaRow[];
  integracoes: IntegracaoSyncRow[];
}) {
  const confirmDialog = useConfirm();
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [revealedSecret, setRevealedSecret] = useState<{ id: string; secret: string } | null>(null);

  // Programação Modal
  const [progModal, setProgModal] = useState(false);
  const [pId, setPId] = useState<string | undefined>();
  const [pTipo, setPTipo] = useState("cinema");
  const [pTitulo, setPTitulo] = useState("");
  const [pCat, setPCat] = useState("");
  const [pClassif, setPClassif] = useState("");
  const [pDesc, setPDesc] = useState("");
  const [pSessoesRaw, setPSessoesRaw] = useState("Todos os dias | 15:30 | Sala 2 | 2D Dublado");
  const [pInicio, setPInicio] = useState("");
  const [pFim, setPFim] = useState("");
  const [pLink, setPLink] = useState("");
  const [pAtivo, setPAtivo] = useState(true);

  // Webhook Modal
  const [whModal, setWhModal] = useState(false);
  const [whNome, setWhNome] = useState("Grade Semanal Cinema");
  const [whCol, setWhCol] = useState<IntegracaoColecao>("programacao_dinamica");

  function openProg(p?: ProgramacaoDinamicaRow) {
    const today = new Date().toISOString().slice(0, 10);
    setPId(p?.id);
    setPTipo(p?.tipo_programacao ?? "cinema");
    setPTitulo(p?.titulo ?? "");
    setPCat(p?.categoria_genero ?? "");
    setPClassif(p?.classificacao ?? "");
    setPDesc(p?.descricao_curta ?? "");
    setPSessoesRaw(
      (p?.horarios_sessoes ?? [])
        .map((s) => [s.dia || "", s.hora || "", s.sala || "", s.formato || "", s.preco || ""].join(" | "))
        .join("\n") || "Todos os dias | 15:30 | Sala 1 | 2D Dublado",
    );
    setPInicio(p?.data_inicio ?? today);
    setPFim(p?.data_fim ?? today);
    setPLink(p?.link_externo ?? "");
    setPAtivo(p ? p.ativo : true);
    setProgModal(true);
  }

  function handleSaveProg() {
    setFeedback(null);
    const sessoes = pSessoesRaw
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [dia, hora, sala, formato, preco] = line.split("|").map((x) => x.trim());
        return { dia, hora, sala, formato, preco };
      });

    startTransition(async () => {
      const res = await saveProgramacaoDinamicaAction(empreendimentoId, {
        id: pId,
        tipo_programacao: pTipo,
        titulo: pTitulo,
        categoria_genero: pCat || null,
        classificacao: pClassif || null,
        descricao_curta: pDesc || null,
        horarios_sessoes: sessoes,
        link_externo: pLink || null,
        data_inicio: pInicio,
        data_fim: pFim,
        ativo: pAtivo,
      });
      if (!res.ok) setFeedback({ ok: false, text: res.error || "Erro ao salvar programação." });
      else {
        setProgModal(false);
        setFeedback({ ok: true, text: "Programação salva." });
      }
    });
  }

  function handleCreateWebhook() {
    setFeedback(null);
    startTransition(async () => {
      const res = await createIntegracaoSyncAction(empreendimentoId, {
        nome: whNome,
        colecao_destino: whCol,
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setWhModal(false);
      setRevealedSecret({ id: res.id, secret: res.plainSecret });
      setFeedback({ ok: true, text: "Webhook criado! Copie o Bearer token exibido abaixo (mostrado apenas uma vez)." });
    });
  }

  function copyText(val: string, label: string) {
    void navigator.clipboard.writeText(val);
    setFeedback({ ok: true, text: `${label} copiado para a área de transferência.` });
  }

  return (
    <div className="space-y-6">
      {feedback && <Feedback message={feedback} onClose={() => setFeedback(null)} />}

      {revealedSecret && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950 space-y-2">
          <div className="flex items-center justify-between">
            <strong>Token Bearer Gerado (copie agora — não será exibido novamente):</strong>
            <button type="button" onClick={() => copyText(revealedSecret.secret, "Token")} className="btn-secondary text-[11px] py-1 px-2">
              <Copy className="h-3 w-3" /> Copiar Token
            </button>
          </div>
          <code className="block break-all rounded bg-white p-2 font-mono text-[11px] border border-emerald-200">
            {revealedSecret.secret}
          </code>
        </div>
      )}

      {/* Programação Dinâmica */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <Film className="h-4 w-4 text-brand-600" /> Programação Dinâmica ({programacao.length})
            </h3>
            <p className="text-xs text-zinc-500">Cinema, teatro ou agenda externa sincronizada manualmente ou via Webhook.</p>
          </div>
          <button type="button" onClick={() => openProg()} className="btn-primary text-xs">
            <Plus className="h-3.5 w-3.5" /> Adicionar Programação Manual
          </button>
        </div>

        {programacao.length === 0 ? (
          <p className="text-xs text-zinc-400">Nenhuma programação cadastrada. O agente usará automaticamente o Link de Fallback configurado.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {programacao.map((p) => (
              <div key={p.id} className="rounded-xl border border-zinc-200 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-zinc-900">{p.titulo}</span>
                  <span className="rounded bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-700">
                    {computeDateStatusBadge(p.data_inicio, p.data_fim, p.ativo)} • {p.origem_dados}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500">
                  {p.tipo_programacao} • {p.data_inicio} a {p.data_fim}
                </p>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => openProg(p)} className="btn-secondary text-[11px] py-1 px-2">Editar</button>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await confirmDialog({
                        title: "Excluir programação",
                        description: `Tem certeza que deseja excluir a programação "${p.titulo}"? Esta ação não pode ser desfeita.`,
                        confirmLabel: "Excluir",
                        danger: true,
                      });
                      if (!ok) return;
                      startTransition(async () => {
                        await deleteProgramacaoDinamicaAction(empreendimentoId, p.id);
                      });
                    }}
                    className="btn-danger text-[11px] py-1 px-2"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Webhooks de Sincronização */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <Webhook className="h-4 w-4 text-brand-600" /> Integrações & Webhooks ({integracoes.length})
            </h3>
            <p className="text-xs text-zinc-500">
              Endpoint seguro com Bearer Token, modos <code>upsert</code> e <code>replace_all</code> e invalidação instantânea de cache.
            </p>
          </div>
          <button type="button" onClick={() => setWhModal(true)} className="btn-secondary text-xs">
            <Plus className="h-3.5 w-3.5" /> Novo Webhook de Sync
          </button>
        </div>

        {integracoes.length === 0 ? (
          <p className="text-xs text-zinc-400">Nenhuma integração webhook criada ainda para esta unidade.</p>
        ) : (
          <div className="space-y-3">
            {integracoes.map((w) => {
              const endpointUrl = `${appBaseUrl.replace(/\/+$/, "")}/api/webhooks/sync/${w.id}`;
              return (
                <div key={w.id} className="rounded-xl border border-zinc-200 p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold text-zinc-900">{w.nome}</span>
                      <span className="ml-2 rounded bg-zinc-100 px-2 py-0.5 text-[10px] font-mono text-zinc-700">{w.colecao_destino}</span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className={`rounded px-2 py-0.5 font-semibold ${w.ultimo_status === "ok" ? "bg-emerald-50 text-emerald-700" : w.ultimo_status === "error" ? "bg-red-50 text-red-700" : "bg-zinc-100 text-zinc-600"}`}>
                        Status: {w.ultimo_status || "aguardando"}
                      </span>
                      {w.ultima_execucao && (
                        <span className="text-zinc-400">{new Date(w.ultima_execucao).toLocaleString("pt-BR")}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 rounded-lg bg-zinc-50 p-2 text-[11px]">
                    <span className="font-semibold text-zinc-600">POST</span>
                    <code className="flex-1 truncate font-mono text-zinc-800">{endpointUrl}</code>
                    <button type="button" onClick={() => copyText(endpointUrl, "URL do Endpoint")} className="btn-ghost text-[11px] py-1 px-2">
                      <Copy className="h-3 w-3" /> Copiar URL
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                    <span>Token: <code>{w.webhook_secret_prefixo || "não gerado"}</code></span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          startTransition(async () => {
                            const res = await rotateIntegracaoSecretAction(empreendimentoId, w.id);
                            if (res.ok) setRevealedSecret({ id: w.id, secret: res.plainSecret });
                            else setFeedback({ ok: false, text: res.error });
                          })
                        }
                        className="btn-secondary text-[11px] py-1 px-2"
                      >
                        <RefreshCw className="h-3 w-3" /> Gerar Novo Token
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await confirmDialog({
                            title: "Excluir webhook de sincronização",
                            description: `Tem certeza que deseja excluir o webhook "${w.nome}"? Sistemas externos que utilizam este endpoint perderão acesso imediatamente.`,
                            confirmLabel: "Excluir webhook",
                            danger: true,
                          });
                          if (!ok) return;
                          startTransition(async () => {
                            await deleteIntegracaoSyncAction(empreendimentoId, w.id);
                          });
                        }}
                        className="btn-danger text-[11px] py-1 px-2"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Programação */}
      <Modal
        open={progModal}
        onClose={() => setProgModal(false)}
        title={pId ? "Editar Programação" : "Nova Programação"}
        footer={
          <>
            <button type="button" onClick={() => setProgModal(false)} className="btn-ghost text-xs">Cancelar</button>
            <button type="button" disabled={pending || !pTitulo.trim() || !pInicio || !pFim} onClick={handleSaveProg} className="btn-primary text-xs">
              {pending ? "Salvando..." : "Salvar"}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Tipo"><input className="input w-full text-xs" value={pTipo} onChange={(e) => setPTipo(e.target.value)} /></Field>
            <Field label="Título" required><input className="input w-full text-xs" value={pTitulo} onChange={(e) => setPTitulo(e.target.value)} /></Field>
            <Field label="Classificação"><input className="input w-full text-xs" value={pClassif} onChange={(e) => setPClassif(e.target.value)} placeholder="12 anos, Livre..." /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Gênero"><input className="input w-full text-xs" value={pCat} onChange={(e) => setPCat(e.target.value)} /></Field>
            <Field label="Data Início" required><input type="date" className="input w-full text-xs" value={pInicio} onChange={(e) => setPInicio(e.target.value)} /></Field>
            <Field label="Data Fim" required><input type="date" className="input w-full text-xs" value={pFim} onChange={(e) => setPFim(e.target.value)} /></Field>
          </div>
          <Field label="Sessões (1 por linha: Dia | Hora | Sala | Formato | Preço)">
            <textarea rows={3} className="input w-full font-mono text-xs" value={pSessoesRaw} onChange={(e) => setPSessoesRaw(e.target.value)} />
          </Field>
          <Field label="Link Externo (Ingressos)"><input className="input w-full text-xs" value={pLink} onChange={(e) => setPLink(e.target.value)} /></Field>
          <Field label="Sinopse / Descrição"><textarea rows={2} className="input w-full text-xs" value={pDesc} onChange={(e) => setPDesc(e.target.value)} /></Field>
          <label className="inline-flex items-center gap-2 text-xs"><input type="checkbox" checked={pAtivo} onChange={(e) => setPAtivo(e.target.checked)} /> Ativo</label>
        </div>
      </Modal>

      {/* Modal Webhook */}
      <Modal
        open={whModal}
        onClose={() => setWhModal(false)}
        title="Novo Webhook de Sincronização"
        footer={
          <>
            <button type="button" onClick={() => setWhModal(false)} className="btn-ghost text-xs">Cancelar</button>
            <button type="button" disabled={pending || !whNome.trim()} onClick={handleCreateWebhook} className="btn-primary text-xs">
              <KeyRound className="h-3.5 w-3.5" /> Criar e Gerar Token
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Nome da Integração" required>
            <input className="input w-full text-xs" value={whNome} onChange={(e) => setWhNome(e.target.value)} />
          </Field>
          <Field label="Coleção de Destino">
            <select className="input w-full text-xs" value={whCol} onChange={(e) => setWhCol(e.target.value as IntegracaoColecao)}>
              <option value="programacao_dinamica">Programação Dinâmica (Cinema / Teatro)</option>
              <option value="agenda_eventos">Agenda de Eventos</option>
              <option value="campanhas_ofertas">Campanhas e Ofertas</option>
              <option value="diretorio_itens">Diretório / Lojas</option>
            </select>
          </Field>
        </div>
      </Modal>
    </div>
  );
}
