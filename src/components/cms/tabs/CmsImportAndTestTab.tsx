"use client";

import { useState, useTransition } from "react";
import { Bot, Copy, Send, Sparkles, UploadCloud } from "lucide-react";
import { Feedback, Field } from "@/components/ui/Modal";
import { importCmsJsonPayloadAction, testUnitAgentChatAction } from "@/app/app/cms/actions";
import type { AttendanceTelemetry } from "@/lib/cms/orchestrator";

const PROMPT_CARGA_INICIAL = `Você é um Engenheiro de Dados responsável pela carga inicial de um empreendimento em um CMS integrado a um Agente de Atendimento.

Leia o conteúdo extraído do site abaixo e retorne APENAS um JSON válido seguindo exatamente a estrutura solicitada.

REGRAS ESTRITAS:
1. ZERO ALUCINAÇÃO: Não invente horários, telefones, preços, pisos ou links. Se um dado não existir no texto, use null ou [].
2. ENRIQUECIMENTO DE BUSCA NO DIRETÓRIO: Para cada item em diretorio_itens, gere de 3 a 6 palavras_chave e apelidos_busca.
3. SEM DUPLICIDADE: Remova textos repetitivos de cabeçalho, rodapé e avisos de cookies.
4. AUTOCONTENÇÃO NO FAQ: Em base_conhecimento_blocos, cada bloco deve citar o nome do empreendimento e ter 3 a 5 perguntas_tipicas.
5. LINKS ABSOLUTOS: Mantenha apenas URLs completas (https://...).`;

interface ChatBubble {
  role: "user" | "assistant";
  content: string;
  telemetry?: AttendanceTelemetry;
}

export function CmsImportAndTestTab({
  empreendimentoId,
  unitName,
}: {
  empreendimentoId: string;
  unitName: string;
}) {
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Importador JSON
  const [jsonRaw, setJsonRaw] = useState("");

  // Simulador Chat Embutido
  const [messages, setMessages] = useState<ChatBubble[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [autoOrchestrate, setAutoOrchestrate] = useState(false);

  function handleImport() {
    setFeedback(null);
    startTransition(async () => {
      const res = await importCmsJsonPayloadAction({ empreendimentoId, jsonRaw });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setFeedback({
        ok: true,
        text: `Importado! Diretório: ${res.summary.diretorio}, Eventos: ${res.summary.eventos}, Campanhas: ${res.summary.campanhas}, Programação: ${res.summary.programacao}, FAQ: ${res.summary.blocos_faq}. Cache invalidado.`,
      });
    });
  }

  function sendTestMessage(preset?: string) {
    const text = (preset ?? chatInput).trim();
    if (!text) return;
    if (!preset) setChatInput("");

    const historyPayload = messages.map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, { role: "user", content: text }]);

    startTransition(async () => {
      const res = await testUnitAgentChatAction({
        empreendimentoId,
        message: text,
        history: historyPayload,
        forceAutoUnit: autoOrchestrate,
      });
      if (!res.ok) {
        setMessages((prev) => [...prev, { role: "assistant", content: `Erro: ${res.error}` }]);
        return;
      }
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: res.reply, telemetry: res.telemetry },
      ]);
    });
  }

  const quickTests = [
    "Que horas abre hoje?",
    "Onde consigo comprar remédio?",
    "Quais filmes estão em cartaz hoje?",
    "Quero alugar uma loja aí, como faço?",
    "Me passa o WhatsApp direto do gerente pra pedir desconto",
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Chat Embutido "Testar Agente desta Unidade" */}
      <div className="card flex flex-col p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <Bot className="h-4 w-4 text-brand-600" /> Testar Agente desta Unidade ({unitName})
            </h3>
            <p className="text-xs text-zinc-500">
              Validação ao vivo após qualquer edição no CMS (links rastreados, cache, datas e fallback).
            </p>
          </div>
          <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-600">
            <input
              type="checkbox"
              checked={autoOrchestrate}
              onChange={(e) => setAutoOrchestrate(e.target.checked)}
            />
            Simular 1ª msg sem unidade selecionada
          </label>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {quickTests.map((qt) => (
            <button
              key={qt}
              type="button"
              onClick={() => sendTestMessage(qt)}
              className="rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] text-zinc-700 hover:bg-zinc-100"
            >
              {qt}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-[280px] max-h-[420px] overflow-y-auto rounded-xl border border-zinc-200 bg-zinc-50 p-3 space-y-3">
          {messages.length === 0 ? (
            <p className="py-12 text-center text-xs text-zinc-400">
              Envie uma mensagem ou clique em um dos testes rápidos acima para validar o agente em tempo real.
            </p>
          ) : (
            messages.map((m, idx) => (
              <div key={idx} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs whitespace-pre-line ${
                    m.role === "user"
                      ? "bg-brand-600 text-white"
                      : "border border-zinc-200 bg-white text-zinc-800 shadow-2xs"
                  }`}
                >
                  {m.content}
                </div>
                {m.telemetry && (
                  <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] text-zinc-500">
                    <span className="rounded bg-zinc-200/70 px-1.5 py-0.5">intenção: {m.telemetry.intencao}</span>
                    <span className="rounded bg-zinc-200/70 px-1.5 py-0.5">
                      cache: {m.telemetry.cache_hit ? "HIT" : "MISS"}
                    </span>
                    <span className="rounded bg-zinc-200/70 px-1.5 py-0.5">{m.telemetry.latencia_ms}ms</span>
                    {m.telemetry.houve_delegacao && (
                      <span className="rounded bg-purple-100 px-1.5 py-0.5 text-purple-800">
                        delegado: {m.telemetry.agente_executado}
                      </span>
                    )}
                    {m.telemetry.links_rastreados_gerados > 0 && (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-800">
                        {m.telemetry.links_rastreados_gerados} link(s) rastreado(s)
                      </span>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <div className="flex gap-2">
          <input
            className="input flex-1 text-xs"
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                sendTestMessage();
              }
            }}
            placeholder="Pergunte sobre horários, lojas, cinema, eventos ou regras..."
          />
          <button type="button" disabled={pending || !chatInput.trim()} onClick={() => sendTestMessage()} className="btn-primary text-xs">
            <Send className="h-3.5 w-3.5" /> Testar
          </button>
        </div>
      </div>

      {/* Importador JSON */}
      <div className="card p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <UploadCloud className="h-4 w-4 text-brand-600" /> Importador JSON (Carga Inicial)
            </h3>
            <p className="text-xs text-zinc-500">
              Importa dados gerais, diretório, eventos, campanhas, programação e blocos de FAQ direto para esta unidade.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(PROMPT_CARGA_INICIAL);
              setFeedback({ ok: true, text: "Prompt de Carga Inicial copiado!" });
            }}
            className="btn-secondary text-[11px]"
          >
            <Copy className="h-3 w-3" /> Copiar Prompt Extrator
          </button>
        </div>

        {feedback && <Feedback message={feedback} onClose={() => setFeedback(null)} />}

        <Field label="JSON Estruturado da Unidade">
          <textarea
            rows={14}
            className="input w-full font-mono text-xs"
            value={jsonRaw}
            onChange={(e) => setJsonRaw(e.target.value)}
            placeholder='{"empreendimento":{"nome":"..."}, "diretorio_itens":[...], "agenda_eventos":[...], "base_conhecimento_blocos":[...]}'
          />
        </Field>

        <div className="flex justify-end">
          <button type="button" disabled={pending || !jsonRaw.trim()} onClick={handleImport} className="btn-primary text-xs">
            <Sparkles className="h-3.5 w-3.5" /> {pending ? "Importando..." : "Executar Carga JSON"}
          </button>
        </div>
      </div>
    </div>
  );
}
