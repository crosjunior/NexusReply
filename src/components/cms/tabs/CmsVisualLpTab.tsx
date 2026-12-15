"use client";

import { useState, useTransition } from "react";
import { Image as ImageIcon, Layers, Plus, Save, Trash2, Upload } from "lucide-react";
import { Feedback, Field, Modal } from "@/components/ui/Modal";
import { useConfirm } from "@/context/ConfirmContext";
import {
  deleteLpBannerAction,
  deleteLpBlocoAction,
  saveLpBannerAction,
  saveLpBlocoAction,
  updateEmpreendimentoInfoAction,
  uploadCmsMediaAction,
} from "@/app/app/cms/actions";
import type {
  BannerLocalExibicao,
  BlocoTipo,
  EmpreendimentoRow,
  LpBannerRow,
  LpBlocoRow,
} from "@/lib/cms/types";

export function CmsVisualLpTab({
  unit,
  banners,
  blocos,
}: {
  unit: EmpreendimentoRow;
  banners: LpBannerRow[];
  blocos: LpBlocoRow[];
}) {
  const confirmDialog = useConfirm();
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Identidade Hero & SEO
  const [logoUrl, setLogoUrl] = useState(unit.identidade_lp?.logo_url || "");
  const [tituloSeo, setTituloSeo] = useState(unit.identidade_lp?.titulo_seo || "");
  const [descricaoSeo, setDescricaoSeo] = useState(unit.identidade_lp?.descricao_seo || "");
  const [textoHero, setTextoHero] = useState(unit.identidade_lp?.texto_hero || "");
  const [subtituloHero, setSubtituloHero] = useState(unit.identidade_lp?.subtitulo_hero || "");
  const [ctaTexto, setCtaTexto] = useState(unit.identidade_lp?.cta_principal?.texto || "");
  const [ctaUrl, setCtaUrl] = useState(unit.identidade_lp?.cta_principal?.url || "");

  // Modal Banner
  const [bannerModal, setBannerModal] = useState(false);
  const [bId, setBId] = useState<string | undefined>();
  const [bLocal, setBLocal] = useState<BannerLocalExibicao>("hero_carrossel");
  const [bOrdem, setBOrdem] = useState(0);
  const [bTitulo, setBTitulo] = useState("");
  const [bSubtitulo, setBSubtitulo] = useState("");
  const [bTextoApoio, setBTextoApoio] = useState("");
  const [bImgDesk, setBImgDesk] = useState("");
  const [bImgMob, setBImgMob] = useState("");
  const [bVideo, setBVideo] = useState("");
  const [bCtaTexto, setBCtaTexto] = useState("");
  const [bCtaUrl, setBCtaUrl] = useState("");
  const [bInicio, setBInicio] = useState("");
  const [bFim, setBFim] = useState("");
  const [bVisivelAgente, setBVisivelAgente] = useState(true);
  const [bAtivo, setBAtivo] = useState(true);

  // Modal Bloco
  const [blocoModal, setBlocoModal] = useState(false);
  const [blId, setBlId] = useState<string | undefined>();
  const [blChave, setBlChave] = useState("sobre");
  const [blOrdem, setBlOrdem] = useState(0);
  const [blTipo, setBlTipo] = useState<BlocoTipo>("texto_rico");
  const [blTitulo, setBlTitulo] = useState("");
  const [blConteudo, setBlConteudo] = useState("");
  const [blTopicosRaw, setBlTopicosRaw] = useState("");
  const [blLinksRaw, setBlLinksRaw] = useState("");
  const [blVisivelAgente, setBlVisivelAgente] = useState(true);
  const [blAtivo, setBlAtivo] = useState(true);

  function saveIdentity() {
    setFeedback(null);
    startTransition(async () => {
      const res = await updateEmpreendimentoInfoAction(unit.id, {
        identidade_lp: {
          logo_url: logoUrl.trim() || null,
          titulo_seo: tituloSeo.trim() || null,
          descricao_seo: descricaoSeo.trim() || null,
          texto_hero: textoHero.trim() || null,
          subtitulo_hero: subtituloHero.trim() || null,
          cta_principal: {
            texto: ctaTexto.trim() || null,
            url: ctaUrl.trim() || null,
          },
        },
      });
      setFeedback(
        res.ok
          ? { ok: true, text: "Identidade Visual & Hero da LP atualizados!" }
          : { ok: false, text: res.error || "Erro ao salvar." },
      );
    });
  }

  function openBanner(b?: LpBannerRow) {
    setBId(b?.id);
    setBLocal(b?.local_exibicao ?? "hero_carrossel");
    setBOrdem(b?.ordem ?? banners.length);
    setBTitulo(b?.titulo ?? "");
    setBSubtitulo(b?.subtitulo ?? "");
    setBTextoApoio(b?.texto_apoio ?? "");
    setBImgDesk(b?.imagem_desktop_url ?? "");
    setBImgMob(b?.imagem_mobile_url ?? "");
    setBVideo(b?.video_url ?? "");
    setBCtaTexto(b?.cta_texto ?? "");
    setBCtaUrl(b?.cta_url ?? "");
    setBInicio(b?.data_inicio ?? "");
    setBFim(b?.data_fim ?? "");
    setBVisivelAgente(b ? b.visivel_para_agente : true);
    setBAtivo(b ? b.ativo : true);
    setBannerModal(true);
  }

  async function handleFileUpload(file: File | undefined, setter: (url: string) => void) {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const res = await uploadCmsMediaAction(unit.id, fd);
    if (res.ok) setter(res.url);
    else setFeedback({ ok: false, text: res.error });
  }

  function handleSaveBanner() {
    setFeedback(null);
    startTransition(async () => {
      const res = await saveLpBannerAction(unit.id, {
        id: bId,
        local_exibicao: bLocal,
        ordem: bOrdem,
        titulo: bTitulo,
        subtitulo: bSubtitulo,
        texto_apoio: bTextoApoio,
        imagem_desktop_url: bImgDesk,
        imagem_mobile_url: bImgMob,
        video_url: bVideo,
        cta_texto: bCtaTexto,
        cta_url: bCtaUrl,
        data_inicio: bInicio || null,
        data_fim: bFim || null,
        visivel_para_agente: bVisivelAgente,
        ativo: bAtivo,
      });
      if (!res.ok) setFeedback({ ok: false, text: res.error || "Erro ao salvar banner." });
      else {
        setBannerModal(false);
        setFeedback({ ok: true, text: "Banner salvo e sincronizado com LP e Agente." });
      }
    });
  }

  function openBloco(b?: LpBlocoRow) {
    setBlId(b?.id);
    setBlChave(b?.secao_chave ?? "sobre");
    setBlOrdem(b?.ordem ?? blocos.length);
    setBlTipo(b?.tipo_bloco ?? "texto_rico");
    setBlTitulo(b?.titulo ?? "");
    setBlConteudo(b?.conteudo_texto ?? "");
    setBlTopicosRaw(
      (b?.topicos ?? []).map((t) => `${t.titulo}${t.descricao ? ` | ${t.descricao}` : ""}`).join("\n"),
    );
    setBlLinksRaw((b?.links ?? []).map((l) => `${l.rotulo} | ${l.url}`).join("\n"));
    setBlVisivelAgente(b ? b.visivel_para_agente : true);
    setBlAtivo(b ? b.ativo : true);
    setBlocoModal(true);
  }

  function handleSaveBloco() {
    setFeedback(null);
    const topicos = blTopicosRaw
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [titulo, ...rest] = line.split("|");
        return { titulo: titulo.trim(), descricao: rest.join("|").trim() || undefined };
      });
    const links = blLinksRaw
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [rotulo, url] = line.split("|");
        return { rotulo: (rotulo || "Acessar").trim(), url: (url || "").trim() };
      })
      .filter((l) => l.url);

    startTransition(async () => {
      const res = await saveLpBlocoAction(unit.id, {
        id: blId,
        secao_chave: blChave,
        ordem: blOrdem,
        tipo_bloco: blTipo,
        titulo: blTitulo,
        conteudo_texto: blConteudo,
        topicos,
        links,
        visivel_para_agente: blVisivelAgente,
        ativo: blAtivo,
      });
      if (!res.ok) setFeedback({ ok: false, text: res.error || "Erro ao salvar bloco." });
      else {
        setBlocoModal(false);
        setFeedback({ ok: true, text: "Bloco de conteúdo salvo." });
      }
    });
  }

  return (
    <div className="space-y-6">
      {feedback && <Feedback message={feedback} onClose={() => setFeedback(null)} />}

      {/* Hero & SEO */}
      <div className="card p-5 space-y-4">
        <h3 className="text-sm font-bold text-zinc-900">Hero, SEO & Identidade da Landing Page</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Título Principal (Hero)">
            <input className="input w-full text-xs" value={textoHero} onChange={(e) => setTextoHero(e.target.value)} />
          </Field>
          <Field label="Subtítulo (Hero)">
            <input className="input w-full text-xs" value={subtituloHero} onChange={(e) => setSubtituloHero(e.target.value)} />
          </Field>
          <Field label="URL do Logo">
            <input className="input w-full text-xs" value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} placeholder="https://..." />
          </Field>
          <Field label="Título SEO">
            <input className="input w-full text-xs" value={tituloSeo} onChange={(e) => setTituloSeo(e.target.value)} />
          </Field>
          <Field label="CTA Principal — Texto">
            <input className="input w-full text-xs" value={ctaTexto} onChange={(e) => setCtaTexto(e.target.value)} placeholder="Ex.: Ver lojas" />
          </Field>
          <Field label="CTA Principal — URL">
            <input className="input w-full text-xs" value={ctaUrl} onChange={(e) => setCtaUrl(e.target.value)} placeholder="https://..." />
          </Field>
        </div>
        <Field label="Descrição SEO">
          <textarea rows={2} className="input w-full text-xs" value={descricaoSeo} onChange={(e) => setDescricaoSeo(e.target.value)} />
        </Field>
        <div className="flex justify-end">
          <button type="button" disabled={pending} onClick={saveIdentity} className="btn-primary text-xs">
            <Save className="h-3.5 w-3.5" /> Salvar Identidade da LP
          </button>
        </div>
      </div>

      {/* Gerenciador Visual de Banners & Carrossel */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <ImageIcon className="h-4 w-4 text-brand-600" /> Banners & Carrossel ({banners.length})
            </h3>
            <p className="text-xs text-zinc-500">
              Suporta upload/URL desktop e mobile, ordenação, datas de vigência e toggle para o agente citar o destaque.
            </p>
          </div>
          <button type="button" onClick={() => openBanner()} className="btn-primary text-xs">
            <Plus className="h-3.5 w-3.5" /> Novo Banner
          </button>
        </div>

        {banners.length === 0 ? (
          <p className="text-xs text-zinc-400">Nenhum banner cadastrado ainda.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {banners.map((b) => (
              <div key={b.id} className="rounded-xl border border-zinc-200 p-3 space-y-2">
                {b.imagem_desktop_url && (
                  <img src={b.imagem_desktop_url} alt={b.titulo || "Banner"} className="h-28 w-full rounded-lg object-cover" />
                )}
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-medium text-zinc-700">{b.local_exibicao}</span>
                  <span>Ordem #{b.ordem}</span>
                </div>
                <p className="text-xs font-semibold text-zinc-900">{b.titulo || "(Sem título)"}</p>
                <div className="flex flex-wrap gap-1.5 text-[10px]">
                  <span className={`rounded px-1.5 py-0.5 ${b.ativo ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-500"}`}>
                    {b.ativo ? "Ativo" : "Inativo"}
                  </span>
                  {b.visivel_para_agente && (
                    <span className="rounded bg-brand-50 px-1.5 py-0.5 text-brand-700">Agente pode citar</span>
                  )}
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" onClick={() => openBanner(b)} className="btn-secondary text-[11px] py-1 px-2">
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await confirmDialog({
                        title: "Excluir banner",
                        description: `Tem certeza que deseja excluir o banner "${b.titulo || "(Sem título)"}"? Esta ação não pode ser desfeita.`,
                        confirmLabel: "Excluir banner",
                        danger: true,
                      });
                      if (!ok) return;
                      startTransition(async () => {
                        await deleteLpBannerAction(unit.id, b.id);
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

      {/* Blocos de Conteúdo */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <Layers className="h-4 w-4 text-brand-600" /> Blocos Institucionais, Tópicos & Vídeos ({blocos.length})
            </h3>
            <p className="text-xs text-zinc-500">Seções estruturadas da LP que também alimentam as respostas institucionais do agente.</p>
          </div>
          <button type="button" onClick={() => openBloco()} className="btn-secondary text-xs">
            <Plus className="h-3.5 w-3.5" /> Novo Bloco
          </button>
        </div>

        {blocos.length === 0 ? (
          <p className="text-xs text-zinc-400">Nenhum bloco cadastrado ainda.</p>
        ) : (
          <div className="space-y-2">
            {blocos.map((b) => (
              <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 p-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-zinc-100 px-2 py-0.5 text-[10px] font-mono text-zinc-700">{b.secao_chave}</span>
                    <span className="text-xs font-semibold text-zinc-900">{b.titulo || "(Sem título)"}</span>
                    <span className="text-[11px] text-zinc-400">({b.tipo_bloco})</span>
                  </div>
                  {b.conteudo_texto && <p className="mt-1 line-clamp-1 text-xs text-zinc-500">{b.conteudo_texto}</p>}
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => openBloco(b)} className="btn-secondary text-[11px] py-1 px-2">
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await confirmDialog({
                        title: "Excluir bloco de conteúdo",
                        description: `Tem certeza que deseja excluir o bloco "${b.titulo || b.secao_chave}"? Esta ação não pode ser desfeita.`,
                        confirmLabel: "Excluir bloco",
                        danger: true,
                      });
                      if (!ok) return;
                      startTransition(async () => {
                        await deleteLpBlocoAction(unit.id, b.id);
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

      {/* Modal Banner */}
      <Modal
        open={bannerModal}
        onClose={() => setBannerModal(false)}
        title={bId ? "Editar Banner" : "Novo Banner / Carrossel"}
        size="lg"
        footer={
          <>
            <button type="button" onClick={() => setBannerModal(false)} className="btn-ghost text-xs">Cancelar</button>
            <button type="button" disabled={pending} onClick={handleSaveBanner} className="btn-primary text-xs">
              {pending ? "Salvando..." : "Salvar Banner"}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Local de Exibição">
              <select className="input w-full text-xs" value={bLocal} onChange={(e) => setBLocal(e.target.value as BannerLocalExibicao)}>
                <option value="hero_carrossel">Hero Carrossel</option>
                <option value="banner_meio">Banner Meio</option>
                <option value="carrossel_destaques">Carrossel Destaques</option>
              </select>
            </Field>
            <Field label="Ordem">
              <input type="number" className="input w-full text-xs" value={bOrdem} onChange={(e) => setBOrdem(Number(e.target.value))} />
            </Field>
            <Field label="Título">
              <input className="input w-full text-xs" value={bTitulo} onChange={(e) => setBTitulo(e.target.value)} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Subtítulo">
              <input className="input w-full text-xs" value={bSubtitulo} onChange={(e) => setBSubtitulo(e.target.value)} />
            </Field>
            <Field label="Texto de Apoio">
              <input className="input w-full text-xs" value={bTextoApoio} onChange={(e) => setBTextoApoio(e.target.value)} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Imagem Desktop (URL ou Upload)">
              <div className="flex gap-1.5">
                <input className="input flex-1 text-xs" value={bImgDesk} onChange={(e) => setBImgDesk(e.target.value)} placeholder="https://..." />
                <label className="btn-secondary cursor-pointer text-xs px-2">
                  <Upload className="h-3.5 w-3.5" />
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => void handleFileUpload(e.target.files?.[0], setBImgDesk)} />
                </label>
              </div>
            </Field>
            <Field label="Imagem Mobile (URL ou Upload)">
              <div className="flex gap-1.5">
                <input className="input flex-1 text-xs" value={bImgMob} onChange={(e) => setBImgMob(e.target.value)} placeholder="https://..." />
                <label className="btn-secondary cursor-pointer text-xs px-2">
                  <Upload className="h-3.5 w-3.5" />
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => void handleFileUpload(e.target.files?.[0], setBImgMob)} />
                </label>
              </div>
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="CTA Texto">
              <input className="input w-full text-xs" value={bCtaTexto} onChange={(e) => setBCtaTexto(e.target.value)} />
            </Field>
            <Field label="CTA URL">
              <input className="input w-full text-xs" value={bCtaUrl} onChange={(e) => setBCtaUrl(e.target.value)} />
            </Field>
            <Field label="Vídeo URL (opcional)">
              <input className="input w-full text-xs" value={bVideo} onChange={(e) => setBVideo(e.target.value)} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Vigência Início (opcional)">
              <input type="date" className="input w-full text-xs" value={bInicio} onChange={(e) => setBInicio(e.target.value)} />
            </Field>
            <Field label="Vigência Fim (opcional)">
              <input type="date" className="input w-full text-xs" value={bFim} onChange={(e) => setBFim(e.target.value)} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-6 pt-2 text-xs">
            <label className="inline-flex items-center gap-2 font-medium text-zinc-700">
              <input type="checkbox" checked={bVisivelAgente} onChange={(e) => setBVisivelAgente(e.target.checked)} />
              Agente também pode citar este destaque
            </label>
            <label className="inline-flex items-center gap-2 font-medium text-zinc-700">
              <input type="checkbox" checked={bAtivo} onChange={(e) => setBAtivo(e.target.checked)} />
              Banner ativo
            </label>
          </div>
        </div>
      </Modal>

      {/* Modal Bloco */}
      <Modal
        open={blocoModal}
        onClose={() => setBlocoModal(false)}
        title={blId ? "Editar Bloco de Conteúdo" : "Novo Bloco de Conteúdo"}
        size="lg"
        footer={
          <>
            <button type="button" onClick={() => setBlocoModal(false)} className="btn-ghost text-xs">Cancelar</button>
            <button type="button" disabled={pending} onClick={handleSaveBloco} className="btn-primary text-xs">
              {pending ? "Salvando..." : "Salvar Bloco"}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Chave da Seção" required>
              <input className="input w-full text-xs" value={blChave} onChange={(e) => setBlChave(e.target.value)} placeholder="sobre, diferenciais, como_chegar" />
            </Field>
            <Field label="Tipo de Bloco">
              <select className="input w-full text-xs" value={blTipo} onChange={(e) => setBlTipo(e.target.value as BlocoTipo)}>
                <option value="texto_rico">Texto Rico</option>
                <option value="lista_topicos">Lista de Tópicos</option>
                <option value="video_destaque">Vídeo Destaque</option>
                <option value="galeria_imagens">Galeria de Imagens</option>
                <option value="links_uteis">Links Úteis</option>
              </select>
            </Field>
            <Field label="Ordem">
              <input type="number" className="input w-full text-xs" value={blOrdem} onChange={(e) => setBlOrdem(Number(e.target.value))} />
            </Field>
          </div>
          <Field label="Título">
            <input className="input w-full text-xs" value={blTitulo} onChange={(e) => setBlTitulo(e.target.value)} />
          </Field>
          <Field label="Conteúdo em Texto">
            <textarea rows={4} className="input w-full text-xs" value={blConteudo} onChange={(e) => setBlConteudo(e.target.value)} />
          </Field>
          <Field label="Tópicos (1 por linha: Título | Descrição)">
            <textarea rows={3} className="input w-full font-mono text-xs" value={blTopicosRaw} onChange={(e) => setBlTopicosRaw(e.target.value)} />
          </Field>
          <Field label="Links Úteis (1 por linha: Rótulo | https://...)">
            <textarea rows={2} className="input w-full font-mono text-xs" value={blLinksRaw} onChange={(e) => setBlLinksRaw(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-6 pt-2 text-xs">
            <label className="inline-flex items-center gap-2 font-medium text-zinc-700">
              <input type="checkbox" checked={blVisivelAgente} onChange={(e) => setBlVisivelAgente(e.target.checked)} />
              Visível para o Agente de IA
            </label>
            <label className="inline-flex items-center gap-2 font-medium text-zinc-700">
              <input type="checkbox" checked={blAtivo} onChange={(e) => setBlAtivo(e.target.checked)} />
              Bloco ativo
            </label>
          </div>
        </div>
      </Modal>
    </div>
  );
}
