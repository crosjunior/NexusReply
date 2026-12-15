"use client";

import { useMemo, useState, useTransition } from "react";
import { Plus, Search, Store, Trash2 } from "lucide-react";
import { Feedback, Field, Modal } from "@/components/ui/Modal";
import { useConfirm } from "@/context/ConfirmContext";
import {
  deleteDiretorioItemAction,
  saveDiretorioItemAction,
  toggleDiretorioItemAtivoAction,
} from "@/app/app/cms/actions";
import type { DiretorioItemRow } from "@/lib/cms/types";

export function CmsDirectoryTab({
  empreendimentoId,
  items,
}: {
  empreendimentoId: string;
  items: DiretorioItemRow[];
}) {
  const confirmDialog = useConfirm();
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [filter, setFilter] = useState("");
  const [modalOpen, setModalOpen] = useState(false);

  const [editId, setEditId] = useState<string | undefined>();
  const [nome, setNome] = useState("");
  const [categoria, setCategoria] = useState("");
  const [subcategoria, setSubcategoria] = useState("");
  const [apelidos, setApelidos] = useState("");
  const [palavras, setPalavras] = useState("");
  const [localizacao, setLocalizacao] = useState("");
  const [descricao, setDescricao] = useState("");
  const [horario, setHorario] = useState("");
  const [telefone, setTelefone] = useState("");
  const [site, setSite] = useState("");
  const [destaque, setDestaque] = useState(false);
  const [ativo, setAtivo] = useState(true);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) =>
      [i.nome, i.categoria, i.localizacao, ...(i.apelidos_busca ?? []), ...(i.palavras_chave ?? [])]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [items, filter]);

  function openModal(item?: DiretorioItemRow) {
    setEditId(item?.id);
    setNome(item?.nome ?? "");
    setCategoria(item?.categoria ?? "");
    setSubcategoria(item?.subcategoria ?? "");
    setApelidos((item?.apelidos_busca ?? []).join(", "));
    setPalavras((item?.palavras_chave ?? []).join(", "));
    setLocalizacao(item?.localizacao ?? "");
    setDescricao(item?.descricao_curta ?? "");
    setHorario(item?.horario_especifico ?? "");
    setTelefone(item?.telefone_whatsapp ?? "");
    setSite(item?.site_ou_instagram ?? "");
    setDestaque(Boolean(item?.destaque_lp));
    setAtivo(item ? item.ativo : true);
    setModalOpen(true);
  }

  function handleSave() {
    setFeedback(null);
    startTransition(async () => {
      const res = await saveDiretorioItemAction(empreendimentoId, {
        id: editId,
        nome,
        categoria: categoria || null,
        subcategoria: subcategoria || null,
        apelidos_busca: apelidos.split(",").map((s) => s.trim()).filter(Boolean),
        palavras_chave: palavras.split(",").map((s) => s.trim()).filter(Boolean),
        localizacao: localizacao || null,
        descricao_curta: descricao || null,
        horario_especifico: horario || null,
        telefone_whatsapp: telefone || null,
        site_ou_instagram: site || null,
        destaque_lp: destaque,
        ativo,
      });
      if (!res.ok) setFeedback({ ok: false, text: res.error || "Erro ao salvar item." });
      else {
        setModalOpen(false);
        setFeedback({ ok: true, text: "Diretório atualizado e sincronizado com LP e Agente." });
      }
    });
  }

  return (
    <div className="space-y-4">
      {feedback && <Feedback message={feedback} onClose={() => setFeedback(null)} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filtrar lojas, apelidos, palavras-chave ou localização..."
            className="input w-full pl-9 text-xs"
          />
        </div>
        <button type="button" onClick={() => openModal()} className="btn-primary text-xs">
          <Plus className="h-3.5 w-3.5" /> Novo Item no Diretório
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="card border-dashed p-10 text-center">
          <Store className="mx-auto h-9 w-9 text-zinc-300" />
          <p className="mt-2 text-xs text-zinc-500">Nenhum item encontrado no diretório.</p>
        </div>
      ) : (
        <div className="card divide-y divide-zinc-100">
          {filtered.map((item) => (
            <div key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-zinc-900">{item.nome}</span>
                  {item.categoria && (
                    <span className="rounded bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-700">{item.categoria}</span>
                  )}
                  {item.localizacao && (
                    <span className="text-xs text-zinc-500">• {item.localizacao}</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {(item.apelidos_busca ?? []).map((a) => (
                    <span key={`ap-${a}`} className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] text-sky-700">
                      apelido: {a}
                    </span>
                  ))}
                  {(item.palavras_chave ?? []).map((kw) => (
                    <span key={`kw-${kw}`} className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] text-brand-700">
                      #{kw}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    startTransition(async () => {
                      await toggleDiretorioItemAtivoAction(empreendimentoId, item.id, !item.ativo);
                    })
                  }
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    item.ativo ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-500"
                  }`}
                >
                  {item.ativo ? "Ativo" : "Inativo"}
                </button>
                <button type="button" onClick={() => openModal(item)} className="btn-secondary text-xs py-1 px-2.5">
                  Editar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await confirmDialog({
                      title: "Excluir item do diretório",
                      description: `Tem certeza que deseja excluir "${item.nome}" do diretório? Esta ação não pode ser desfeita.`,
                      confirmLabel: "Excluir item",
                      danger: true,
                    });
                    if (!ok) return;
                    startTransition(async () => {
                      await deleteDiretorioItemAction(empreendimentoId, item.id);
                    });
                  }}
                  className="btn-danger p-1.5"
                  aria-label="Excluir"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editId ? "Editar Item do Diretório" : "Novo Item do Diretório"}
        size="lg"
        footer={
          <>
            <button type="button" onClick={() => setModalOpen(false)} className="btn-ghost text-xs">Cancelar</button>
            <button type="button" disabled={pending || !nome.trim()} onClick={handleSave} className="btn-primary text-xs">
              {pending ? "Salvando..." : "Salvar Item"}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Nome" required>
              <input className="input w-full text-xs" value={nome} onChange={(e) => setNome(e.target.value)} />
            </Field>
            <Field label="Categoria">
              <input className="input w-full text-xs" value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder="Alimentação, Saúde, Moda..." />
            </Field>
            <Field label="Subcategoria">
              <input className="input w-full text-xs" value={subcategoria} onChange={(e) => setSubcategoria(e.target.value)} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Apelidos de Busca (vírgula)" hint="Ex.: bk, burguer kin, mequi, macdonals">
              <input className="input w-full text-xs" value={apelidos} onChange={(e) => setApelidos(e.target.value)} />
            </Field>
            <Field label="Palavras-chave / Sinônimos (vírgula)" hint="Ex.: remedio, farmacia, cafe, oculos">
              <input className="input w-full text-xs" value={palavras} onChange={(e) => setPalavras(e.target.value)} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Localização / Piso">
              <input className="input w-full text-xs" value={localizacao} onChange={(e) => setLocalizacao(e.target.value)} placeholder="Piso L2 - Loja 214" />
            </Field>
            <Field label="Horário Específico">
              <input className="input w-full text-xs" value={horario} onChange={(e) => setHorario(e.target.value)} />
            </Field>
            <Field label="Telefone / WhatsApp">
              <input className="input w-full text-xs" value={telefone} onChange={(e) => setTelefone(e.target.value)} />
            </Field>
          </div>
          <Field label="Site ou Instagram">
            <input className="input w-full text-xs" value={site} onChange={(e) => setSite(e.target.value)} placeholder="https://..." />
          </Field>
          <Field label="Descrição Curta">
            <textarea rows={2} className="input w-full text-xs" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
          </Field>
          <div className="flex gap-6 pt-1 text-xs">
            <label className="inline-flex items-center gap-2 font-medium text-zinc-700">
              <input type="checkbox" checked={destaque} onChange={(e) => setDestaque(e.target.checked)} /> Destaque na LP
            </label>
            <label className="inline-flex items-center gap-2 font-medium text-zinc-700">
              <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> Ativo
            </label>
          </div>
        </div>
      </Modal>
    </div>
  );
}
