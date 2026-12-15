"use client";

import { useState, useTransition } from "react";
import { Calendar, Plus, Tag, Trash2 } from "lucide-react";
import { Feedback, Field, Modal } from "@/components/ui/Modal";
import { useConfirm } from "@/context/ConfirmContext";
import {
  deleteAgendaEventoAction,
  deleteCampanhaOfertaAction,
  saveAgendaEventoAction,
  saveCampanhaOfertaAction,
} from "@/app/app/cms/actions";
import { computeDateStatusBadge } from "@/lib/cms/dates";
import type { AgendaEventoRow, CampanhaOfertaRow } from "@/lib/cms/types";

function StatusBadge({ dataInicio, dataFim, ativo }: { dataInicio: string; dataFim: string; ativo: boolean }) {
  const status = computeDateStatusBadge(dataInicio, dataFim, ativo);
  const cls =
    status === "Ativo"
      ? "bg-emerald-50 text-emerald-700"
      : status === "Agendado"
      ? "bg-sky-50 text-sky-700"
      : status === "Expirado"
      ? "bg-red-50 text-red-700"
      : "bg-zinc-100 text-zinc-500";
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${cls}`}>{status}</span>;
}

export function CmsEventsCampaignsTab({
  empreendimentoId,
  eventos,
  campanhas,
}: {
  empreendimentoId: string;
  eventos: AgendaEventoRow[];
  campanhas: CampanhaOfertaRow[];
}) {
  const confirmDialog = useConfirm();
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Evento modal
  const [evtOpen, setEvtOpen] = useState(false);
  const [eId, setEId] = useState<string | undefined>();
  const [eTitulo, setETitulo] = useState("");
  const [eCat, setECat] = useState("");
  const [eDesc, setEDesc] = useState("");
  const [eLocal, setELocal] = useState("");
  const [eInicio, setEInicio] = useState("");
  const [eFim, setEFim] = useState("");
  const [eHorarios, setEHorarios] = useState("");
  const [eGratuito, setEGratuito] = useState(true);
  const [eValor, setEValor] = useState("");
  const [eLink, setELink] = useState("");
  const [eAtivo, setEAtivo] = useState(true);

  // Campanha modal
  const [campOpen, setCampOpen] = useState(false);
  const [cId, setCId] = useState<string | undefined>();
  const [cTitulo, setCTitulo] = useState("");
  const [cDesc, setCDesc] = useState("");
  const [cRegras, setCRegras] = useState("");
  const [cInicio, setCInicio] = useState("");
  const [cFim, setCFim] = useState("");
  const [cLink, setCLink] = useState("");
  const [cAtivo, setCAtivo] = useState(true);

  function openEvento(e?: AgendaEventoRow) {
    const today = new Date().toISOString().slice(0, 10);
    setEId(e?.id);
    setETitulo(e?.titulo ?? "");
    setECat(e?.categoria ?? "");
    setEDesc(e?.descricao_curta ?? "");
    setELocal(e?.local_interno ?? "");
    setEInicio(e?.data_inicio ?? today);
    setEFim(e?.data_fim ?? today);
    setEHorarios(e?.horarios_texto ?? "");
    setEGratuito(e ? e.gratuito : true);
    setEValor(e?.valor_ou_regra ?? "");
    setELink(e?.link_detalhes_ou_inscricao ?? "");
    setEAtivo(e ? e.ativo : true);
    setEvtOpen(true);
  }

  function openCampanha(c?: CampanhaOfertaRow) {
    const today = new Date().toISOString().slice(0, 10);
    setCId(c?.id);
    setCTitulo(c?.titulo ?? "");
    setCDesc(c?.descricao ?? "");
    setCRegras(c?.regras_principais ?? "");
    setCInicio(c?.data_inicio ?? today);
    setCFim(c?.data_fim ?? today);
    setCLink(c?.link_regulamento ?? "");
    setCAtivo(c ? c.ativo : true);
    setCampOpen(true);
  }

  function saveEvento() {
    setFeedback(null);
    startTransition(async () => {
      const res = await saveAgendaEventoAction(empreendimentoId, {
        id: eId,
        titulo: eTitulo,
        categoria: eCat || null,
        descricao_curta: eDesc || null,
        local_interno: eLocal || null,
        data_inicio: eInicio,
        data_fim: eFim,
        horarios_texto: eHorarios || null,
        gratuito: eGratuito,
        valor_ou_regra: eValor || null,
        link_detalhes_ou_inscricao: eLink || null,
        ativo: eAtivo,
      });
      if (!res.ok) setFeedback({ ok: false, text: res.error || "Erro ao salvar evento." });
      else {
        setEvtOpen(false);
        setFeedback({ ok: true, text: "Evento salvo." });
      }
    });
  }

  function saveCampanha() {
    setFeedback(null);
    startTransition(async () => {
      const res = await saveCampanhaOfertaAction(empreendimentoId, {
        id: cId,
        titulo: cTitulo,
        descricao: cDesc || null,
        regras_principais: cRegras || null,
        data_inicio: cInicio,
        data_fim: cFim,
        link_regulamento: cLink || null,
        ativo: cAtivo,
      });
      if (!res.ok) setFeedback({ ok: false, text: res.error || "Erro ao salvar campanha." });
      else {
        setCampOpen(false);
        setFeedback({ ok: true, text: "Campanha salva." });
      }
    });
  }

  return (
    <div className="space-y-6">
      {feedback && <Feedback message={feedback} onClose={() => setFeedback(null)} />}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Eventos */}
        <div className="card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <Calendar className="h-4 w-4 text-brand-600" /> Agenda de Eventos ({eventos.length})
            </h3>
            <button type="button" onClick={() => openEvento()} className="btn-primary text-xs">
              <Plus className="h-3.5 w-3.5" /> Novo Evento
            </button>
          </div>
          {eventos.length === 0 ? (
            <p className="text-xs text-zinc-400">Nenhum evento cadastrado.</p>
          ) : (
            <div className="space-y-2.5">
              {eventos.map((e) => (
                <div key={e.id} className="rounded-xl border border-zinc-200 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-zinc-900">{e.titulo}</span>
                    <StatusBadge dataInicio={e.data_inicio} dataFim={e.data_fim} ativo={e.ativo} />
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    {e.data_inicio} a {e.data_fim} {e.local_interno ? `• ${e.local_interno}` : ""}
                  </p>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => openEvento(e)} className="btn-secondary text-[11px] py-1 px-2">Editar</button>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await confirmDialog({
                          title: "Excluir evento",
                          description: `Tem certeza que deseja excluir o evento "${e.titulo}"? Esta ação não pode ser desfeita.`,
                          confirmLabel: "Excluir evento",
                          danger: true,
                        });
                        if (!ok) return;
                        startTransition(async () => {
                          await deleteAgendaEventoAction(empreendimentoId, e.id);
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

        {/* Campanhas */}
        <div className="card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <Tag className="h-4 w-4 text-brand-600" /> Campanhas & Ofertas ({campanhas.length})
            </h3>
            <button type="button" onClick={() => openCampanha()} className="btn-primary text-xs">
              <Plus className="h-3.5 w-3.5" /> Nova Campanha
            </button>
          </div>
          {campanhas.length === 0 ? (
            <p className="text-xs text-zinc-400">Nenhuma campanha cadastrada.</p>
          ) : (
            <div className="space-y-2.5">
              {campanhas.map((c) => (
                <div key={c.id} className="rounded-xl border border-zinc-200 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-zinc-900">{c.titulo}</span>
                    <StatusBadge dataInicio={c.data_inicio} dataFim={c.data_fim} ativo={c.ativo} />
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    {c.data_inicio} a {c.data_fim}
                  </p>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => openCampanha(c)} className="btn-secondary text-[11px] py-1 px-2">Editar</button>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await confirmDialog({
                          title: "Excluir campanha",
                          description: `Tem certeza que deseja excluir a campanha "${c.titulo}"? Esta ação não pode ser desfeita.`,
                          confirmLabel: "Excluir campanha",
                          danger: true,
                        });
                        if (!ok) return;
                        startTransition(async () => {
                          await deleteCampanhaOfertaAction(empreendimentoId, c.id);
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
      </div>

      {/* Modal Evento */}
      <Modal
        open={evtOpen}
        onClose={() => setEvtOpen(false)}
        title={eId ? "Editar Evento" : "Novo Evento"}
        footer={
          <>
            <button type="button" onClick={() => setEvtOpen(false)} className="btn-ghost text-xs">Cancelar</button>
            <button type="button" disabled={pending || !eTitulo.trim() || !eInicio || !eFim} onClick={saveEvento} className="btn-primary text-xs">
              {pending ? "Salvando..." : "Salvar Evento"}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Título" required><input className="input w-full text-xs" value={eTitulo} onChange={(e) => setETitulo(e.target.value)} /></Field>
            <Field label="Categoria"><input className="input w-full text-xs" value={eCat} onChange={(e) => setECat(e.target.value)} /></Field>
            <Field label="Data Início" required><input type="date" className="input w-full text-xs" value={eInicio} onChange={(e) => setEInicio(e.target.value)} /></Field>
            <Field label="Data Fim" required><input type="date" className="input w-full text-xs" value={eFim} onChange={(e) => setEFim(e.target.value)} /></Field>
            <Field label="Local Interno"><input className="input w-full text-xs" value={eLocal} onChange={(e) => setELocal(e.target.value)} /></Field>
            <Field label="Horários"><input className="input w-full text-xs" value={eHorarios} onChange={(e) => setEHorarios(e.target.value)} /></Field>
          </div>
          <Field label="Descrição Curta"><textarea rows={2} className="input w-full text-xs" value={eDesc} onChange={(e) => setEDesc(e.target.value)} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Link Detalhes / Inscrição"><input className="input w-full text-xs" value={eLink} onChange={(e) => setELink(e.target.value)} /></Field>
            <Field label="Valor ou Regra"><input className="input w-full text-xs" value={eValor} onChange={(e) => setEValor(e.target.value)} /></Field>
          </div>
          <div className="flex gap-6 text-xs">
            <label className="inline-flex items-center gap-2"><input type="checkbox" checked={eGratuito} onChange={(e) => setEGratuito(e.target.checked)} /> Entrada gratuita</label>
            <label className="inline-flex items-center gap-2"><input type="checkbox" checked={eAtivo} onChange={(e) => setEAtivo(e.target.checked)} /> Ativo</label>
          </div>
        </div>
      </Modal>

      {/* Modal Campanha */}
      <Modal
        open={campOpen}
        onClose={() => setCampOpen(false)}
        title={cId ? "Editar Campanha" : "Nova Campanha"}
        footer={
          <>
            <button type="button" onClick={() => setCampOpen(false)} className="btn-ghost text-xs">Cancelar</button>
            <button type="button" disabled={pending || !cTitulo.trim() || !cInicio || !cFim} onClick={saveCampanha} className="btn-primary text-xs">
              {pending ? "Salvando..." : "Salvar Campanha"}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Título" required><input className="input w-full text-xs" value={cTitulo} onChange={(e) => setCTitulo(e.target.value)} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Data Início" required><input type="date" className="input w-full text-xs" value={cInicio} onChange={(e) => setCInicio(e.target.value)} /></Field>
            <Field label="Data Fim" required><input type="date" className="input w-full text-xs" value={cFim} onChange={(e) => setCFim(e.target.value)} /></Field>
          </div>
          <Field label="Descrição"><textarea rows={2} className="input w-full text-xs" value={cDesc} onChange={(e) => setCDesc(e.target.value)} /></Field>
          <Field label="Regras Principais"><textarea rows={2} className="input w-full text-xs" value={cRegras} onChange={(e) => setCRegras(e.target.value)} /></Field>
          <Field label="Link do Regulamento"><input className="input w-full text-xs" value={cLink} onChange={(e) => setCLink(e.target.value)} /></Field>
          <label className="inline-flex items-center gap-2 text-xs"><input type="checkbox" checked={cAtivo} onChange={(e) => setCAtivo(e.target.checked)} /> Campanha ativa</label>
        </div>
      </Modal>
    </div>
  );
}
