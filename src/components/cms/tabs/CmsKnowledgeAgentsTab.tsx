"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { BookOpen, Bot, ExternalLink, Save } from "lucide-react";
import { Feedback, Field } from "@/components/ui/Modal";
import {
  saveCmsAgentProfileAction,
  saveCmsKnowledgeScopeAction,
  updateEmpreendimentoInfoAction,
} from "@/app/app/cms/actions";
import type { AgentePapel, EmpreendimentoRow, KnowledgeEscopo } from "@/lib/cms/types";

export interface CmsKbOption {
  id: string;
  name: string;
  category: string;
  escopo: KnowledgeEscopo;
  empreendimento_id: string | null;
  max_documentos: number;
  docsCount: number;
}

export interface CmsAgentOption {
  id: string;
  name: string;
  status: string;
  papel: AgentePapel | null;
  intencoes_atendidas: string[];
  knowledge_base_ids: string[];
  modelo_ia: string | null;
}

export function CmsKnowledgeAgentsTab({
  unit,
  bases,
  agents,
}: {
  unit: EmpreendimentoRow;
  bases: CmsKbOption[];
  agents: CmsAgentOption[];
}) {
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [defaultBaseId, setDefaultBaseId] = useState(unit.base_conhecimento_padrao_id || "");
  const [customAgentId, setCustomAgentId] = useState(unit.agente_customizado_id || "");
  const [kbScopes, setKbScopes] = useState<Record<string, { escopo: KnowledgeEscopo; empId: string | null }>>(
    Object.fromEntries(bases.map((b) => [b.id, { escopo: b.escopo, empId: b.empreendimento_id }])),
  );

  const [agentEdits, setAgentEdits] = useState<
    Record<string, { papel: AgentePapel; intencoes: string; bases: string[]; modelo: string }>
  >(
    Object.fromEntries(
      agents.map((a) => [
        a.id,
        {
          papel: a.papel ?? "atendimento_unidade",
          intencoes: (a.intencoes_atendidas ?? []).join(", "),
          bases: a.knowledge_base_ids ?? [],
          modelo: a.modelo_ia ?? "",
        },
      ]),
    ),
  );

  function saveUnitLinks() {
    setFeedback(null);
    startTransition(async () => {
      const res = await updateEmpreendimentoInfoAction(unit.id, {
        base_conhecimento_padrao_id: defaultBaseId || null,
        agente_customizado_id: customAgentId || null,
      });
      setFeedback(
        res.ok
          ? { ok: true, text: "Vínculo de base e sub-agente da unidade salvo." }
          : { ok: false, text: res.error || "Erro ao salvar." },
      );
    });
  }

  function saveKbScope(baseId: string) {
    const cfg = kbScopes[baseId];
    if (!cfg) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await saveCmsKnowledgeScopeAction(unit.id, {
        baseId,
        escopo: cfg.escopo,
        vinculadaEmpId: cfg.escopo === "global" ? null : unit.id,
      });
      setFeedback(
        res.ok
          ? { ok: true, text: "Escopo de isolamento da base atualizado." }
          : { ok: false, text: res.error || "Erro ao atualizar base." },
      );
    });
  }

  function toggleAgentBase(agentId: string, baseId: string) {
    setAgentEdits((prev) => {
      const cur = prev[agentId];
      if (!cur) return prev;
      const exists = cur.bases.includes(baseId);
      if (!exists && cur.bases.length >= 5) {
        setFeedback({ ok: false, text: "Governança: cada agente pode vincular no máximo 5 bases de conhecimento." });
        return prev;
      }
      return {
        ...prev,
        [agentId]: {
          ...cur,
          bases: exists ? cur.bases.filter((id) => id !== baseId) : [...cur.bases, baseId],
        },
      };
    });
  }

  function saveAgent(agentId: string) {
    const cur = agentEdits[agentId];
    if (!cur) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await saveCmsAgentProfileAction(unit.id, {
        agentId,
        papel: cur.papel,
        intencoes_atendidas: cur.intencoes.split(",").map((s) => s.trim()).filter(Boolean),
        knowledge_base_ids: cur.bases,
        modelo_ia: cur.modelo || null,
      });
      setFeedback(
        res.ok
          ? { ok: true, text: "Perfil do agente atualizado com sucesso." }
          : { ok: false, text: res.error || "Erro ao atualizar agente." },
      );
    });
  }

  return (
    <div className="space-y-6">
      {feedback && <Feedback message={feedback} onClose={() => setFeedback(null)} />}

      {/* Vínculos diretos da Unidade */}
      <div className="card p-5 space-y-4">
        <h3 className="text-sm font-bold text-zinc-900">Configuração de IA da Unidade ({unit.nome})</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Base de Conhecimento Padrão desta Unidade">
            <select className="input w-full text-xs" value={defaultBaseId} onChange={(e) => setDefaultBaseId(e.target.value)}>
              <option value="">Nenhuma (apenas bases globais/sazonais)</option>
              {bases.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.docsCount}/{b.max_documentos} docs)
                </option>
              ))}
            </select>
          </Field>
          <Field label="Sub-agente Customizado (Opcional)" hint="Se selecionado, assume automaticamente os atendimentos desta unidade.">
            <select className="input w-full text-xs" value={customAgentId} onChange={(e) => setCustomAgentId(e.target.value)}>
              <option value="">Usar motor padrão + delegação por intenção</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.papel || "padrão"})
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="flex justify-end">
          <button type="button" disabled={pending} onClick={saveUnitLinks} className="btn-primary text-xs">
            <Save className="h-3.5 w-3.5" /> Salvar Vínculos da Unidade
          </button>
        </div>
      </div>

      {/* Bases de Conhecimento (Teto 30 docs + Escopo) */}
      <div className="card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <BookOpen className="h-4 w-4 text-brand-600" /> Bases de Conhecimento (Teto 30 docs / base)
            </h3>
            <p className="text-xs text-zinc-500">
              Bases marcadas para outra unidade ficam bloqueadas na busca vetorial desta sessão.
            </p>
          </div>
          <Link href="/app/knowledge" className="btn-secondary text-xs">
            Gerenciar Documentos <ExternalLink className="h-3 w-3" />
          </Link>
        </div>

        <div className="divide-y divide-zinc-100">
          {bases.map((b) => {
            const cfg = kbScopes[b.id] ?? { escopo: b.escopo, empId: b.empreendimento_id };
            const otherUnit = b.empreendimento_id && b.empreendimento_id !== unit.id;
            return (
              <div key={b.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <Link href={`/app/knowledge/${b.id}`} className="text-xs font-bold text-zinc-900 hover:text-brand-600">
                      {b.name}
                    </Link>
                    <span className="rounded bg-zinc-100 px-2 py-0.5 text-[10px] font-mono text-zinc-700">
                      {b.docsCount}/{b.max_documentos} docs
                    </span>
                    {otherUnit && (
                      <span className="rounded bg-amber-50 px-2 py-0.5 text-[10px] text-amber-800">Outra unidade</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    className="input text-xs"
                    value={cfg.escopo}
                    onChange={(e) =>
                      setKbScopes((prev) => ({
                        ...prev,
                        [b.id]: { ...cfg, escopo: e.target.value as KnowledgeEscopo },
                      }))
                    }
                  >
                    <option value="global">Global (todas as unidades)</option>
                    <option value="empreendimento">Exclusiva desta unidade</option>
                    <option value="sazonal">Sazonal desta unidade</option>
                  </select>
                  <button type="button" disabled={pending} onClick={() => saveKbScope(b.id)} className="btn-secondary text-xs py-1.5">
                    Aplicar
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Agentes e Vínculo 1-5 bases */}
      <div className="card p-5 space-y-4">
        <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
          <Bot className="h-4 w-4 text-brand-600" /> Perfis de Agentes & Bases Vinculadas (1 a 5)
        </h3>
        <div className="space-y-4">
          {agents.map((a) => {
            const ed = agentEdits[a.id];
            if (!ed) return null;
            return (
              <div key={a.id} className="rounded-xl border border-zinc-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold text-zinc-900">{a.name}</span>
                    <span className="ml-2 text-[11px] text-zinc-500">({ed.bases.length}/5 bases vinculadas)</span>
                  </div>
                  <button type="button" disabled={pending} onClick={() => saveAgent(a.id)} className="btn-primary text-xs py-1">
                    <Save className="h-3 w-3" /> Salvar Agente
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Papel no Orquestrador">
                    <select
                      className="input w-full text-xs"
                      value={ed.papel}
                      onChange={(e) =>
                        setAgentEdits((prev) => ({
                          ...prev,
                          [a.id]: { ...ed, papel: e.target.value as AgentePapel },
                        }))
                      }
                    >
                      <option value="orquestrador">Orquestrador</option>
                      <option value="atendimento_unidade">Atendimento Unidade</option>
                      <option value="especialista_intencao">Especialista por Intenção</option>
                    </select>
                  </Field>
                  <Field label="Intenções Atendidas (vírgula)" hint="Ex.: comercial_locacao, suporte_chamado">
                    <input
                      className="input w-full text-xs"
                      value={ed.intencoes}
                      onChange={(e) =>
                        setAgentEdits((prev) => ({
                          ...prev,
                          [a.id]: { ...ed, intencoes: e.target.value },
                        }))
                      }
                    />
                  </Field>
                  <Field label="Modelo Econômico (opcional)">
                    <input
                      className="input w-full text-xs"
                      value={ed.modelo}
                      onChange={(e) =>
                        setAgentEdits((prev) => ({
                          ...prev,
                          [a.id]: { ...ed, modelo: e.target.value },
                        }))
                      }
                      placeholder="Auto Tier 1 (econômico)"
                    />
                  </Field>
                </div>

                <div className="flex flex-wrap gap-2">
                  {bases.map((b) => (
                    <label
                      key={b.id}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 py-1 text-xs text-zinc-700 hover:bg-zinc-50"
                    >
                      <input
                        type="checkbox"
                        checked={ed.bases.includes(b.id)}
                        onChange={() => toggleAgentBase(a.id, b.id)}
                      />
                      {b.name}
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
