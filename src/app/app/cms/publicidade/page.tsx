"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AdSectionModal } from "@/components/cms-v2/AdSectionModal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Badge, Btn, Card, Empty, fmtDate, PageHeader, SiteChips, Spinner } from "@/components/cms-v2/ui";
import {
  AD_FORMAT_LIST,
  AD_SECTION_FORMATS,
  getAdSectionConfig,
  isAdSection,
  type AdSectionPlacement,
} from "@/lib/cms-v2/ad-sections";
import { cmsApi } from "@/lib/cms-v2/api-client";
import { toast, useCmsHref, useMeta } from "@/lib/cms-v2/store";
import { imgSrc, type Item, type Section } from "@/lib/cms-v2/types";

const POS: [string, string, string][] = [
  ["hero_carousel", "Carrossel de destaque (topo)", "Banner rotativo logo abaixo do topo da página."],
  ["directory_first", "Loja em evidência", "Primeiro card do diretório de lojas, com selo de patrocínio."],
  ["agenda_featured", "Evento da semana", "Destaque na agenda de eventos."],
  ["chatbot", "Dica no chatbot", "Sugestão patrocinada nas respostas do assistente."],
  ["banner", "Faixa entre seções", "Banner largo entre duas seções da página."],
];

const PLACEMENT_LABEL: Record<AdSectionPlacement, string> = {
  top: "Topo da página",
  after_hero: "Logo após o Hero",
  after_section: "Após seção selecionada",
  before_footer: "Antes do rodapé",
  opening_modal: "Modal Fullpage na abertura do site",
};

const adState = (a: Item) => {
  const n = Date.now();
  if (a.status !== "published") return ["Rascunho", "warning"] as const;
  if (a.starts_at && Date.parse(a.starts_at) > n) return ["Agendado", "blue"] as const;
  if (a.ends_at && Date.parse(a.ends_at) < n) return ["Encerrado", "gray"] as const;
  return ["No ar", "success"] as const;
};

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export default function CmsAdsPage() {
  const { sites, current } = useMeta();
  const cmsHref = useCmsHref();
  const [ads, setAds] = useState<Item[] | null>(null);
  const [stats, setStats] = useState<any[]>([]);
  const [adSections, setAdSections] = useState<Section[]>([]);
  const [loadingSections, setLoadingSections] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSection, setEditingSection] = useState<Section | null>(null);
  const [sectionToDelete, setSectionToDelete] = useState<Section | null>(null);
  const [deletingSection, setDeletingSection] = useState(false);

  const loadAdSections = useCallback(async () => {
    const targetSlugs = current ? [current] : sites.map((s) => s.slug);
    if (targetSlugs.length === 0) {
      setAdSections([]);
      setLoadingSections(false);
      return;
    }
    setLoadingSections(true);
    try {
      const lists = await Promise.all(
        targetSlugs.map((slug) => cmsApi.sections(slug).catch(() => [] as Section[])),
      );
      const merged = lists
        .flat()
        .filter((s) => isAdSection(s))
        .sort((a, b) => (a.site || "").localeCompare(b.site || "") || (a.sort || 0) - (b.sort || 0));
      setAdSections(merged);
    } finally {
      setLoadingSections(false);
    }
  }, [current, sites]);

  useEffect(() => {
    cmsApi
      .items("anuncios")
      .then(setAds)
      .catch(() => setAds([]));
    cmsApi
      .adStats()
      .then(setStats)
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadAdSections();
  }, [loadAdSections]);

  if (!ads) return <Spinner />;

  const filteredAds = current ? ads.filter((a) => a.sites.includes(current)) : ads;
  const filteredIds = new Set(filteredAds.map((a) => a.id));
  const filteredStats = current ? stats.filter((s) => filteredIds.has(s.item_id)) : stats;
  const newAdHref = current ? `/c/anuncios/novo?site=${encodeURIComponent(current)}` : "/c/anuncios/novo";

  const st = (id: string) =>
    filteredStats
      .filter((s) => s.item_id === id)
      .reduce((a, s) => ({ v: a.v + (Number(s.views) || 0), c: a.c + (Number(s.clicks) || 0) }), {
        v: 0,
        c: 0,
      });

  const live = filteredAds.filter((a) => adState(a)[0] === "No ar");
  const activeSectionsCount = adSections.filter((s) => s.visible !== false).length;
  const total = live.reduce((s, a) => s + (Number(a.data.valor) || 0), 0);
  const pend = filteredAds
    .filter((a) => a.data.pagamento === "Pendente")
    .reduce((s, a) => s + (Number(a.data.valor) || 0), 0);
  const totalClicks = filteredStats.reduce((s, r) => s + (Number(r.clicks) || 0), 0);

  const toggleSectionVisibility = async (sec: Section) => {
    try {
      const updated = await cmsApi.saveSection({
        id: sec.id,
        site: sec.site,
        key: sec.key,
        label: sec.label,
        type: sec.type,
        sort: sec.sort,
        visible: !sec.visible,
        data: sec.data,
      });
      setAdSections((prev) => prev.map((s) => (s.id === sec.id ? updated : s)));
      toast(updated.visible ? "Seção ativada na LP" : "Seção ocultada da LP");
    } catch (e: any) {
      toast("Erro ao alterar visibilidade: " + (e?.message || String(e)), "error");
    }
  };

  const removeSection = (sec: Section) => {
    setSectionToDelete(sec);
  };

  const confirmRemoveSection = async () => {
    if (!sectionToDelete) return;
    setDeletingSection(true);
    try {
      await cmsApi.deleteSection(sectionToDelete.id);
      setAdSections((prev) => prev.filter((s) => s.id !== sectionToDelete.id));
      toast("Seção de publicidade removida");
      setSectionToDelete(null);
    } catch (e: any) {
      toast("Erro ao remover seção: " + (e?.message || String(e)), "error");
    } finally {
      setDeletingSection(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Publicidade"
        desc="Adicione seções de publicidade diretamente em qualquer local da landing page (Banners 1920×540, Carrossel de Banners, Coluna Vertical 1:1, Carrossel Horizontal 3:4 e Modal Fullpage) e gerencie anúncios patrocinados."
        actions={
          <div className="flex flex-wrap gap-2">
            <Btn
              onClick={() => {
                setEditingSection(null);
                setModalOpen(true);
              }}
            >
              ＋ Nova seção de publicidade
            </Btn>
            <Btn variant="outline" to={newAdHref}>
              ＋ Novo anúncio comercial
            </Btn>
          </div>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {[
          ["Seções ativas na LP", activeSectionsCount],
          ["Anúncios no ar", live.length],
          ["Receita no ar", brl(total)],
          ["A receber", brl(pend)],
          ["Cliques (30 dias)", totalClicks],
        ].map(([l, v]) => (
          <div
            key={String(l)}
            className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]"
          >
            <p className="text-sm text-gray-500">{l}</p>
            <p className="mt-1 text-2xl font-bold text-gray-800 dark:text-white/90">{v}</p>
          </div>
        ))}
      </div>

      {/* SEÇÕES MODULARES DE PUBLICIDADE CONFIGURADAS NA LANDING PAGE */}
      <div className="mb-8">
        <Card
          title={
            <>
              Seções de publicidade na Landing Page{" "}
              <span className="ms-2 text-sm font-normal text-gray-500">
                Escolha o formato, o local exato na página e faça upload com corte automático e limite de 5 MB.
              </span>
            </>
          }
          actions={
            <Btn
              size="sm"
              onClick={() => {
                setEditingSection(null);
                setModalOpen(true);
              }}
            >
              ＋ Adicionar seção
            </Btn>
          }
        >
          {/* Guia rápido dos 5 formatos disponíveis */}
          <div className="mb-5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            {AD_FORMAT_LIST.map((f) => (
              <button
                key={f.format}
                type="button"
                onClick={() => {
                  setEditingSection(null);
                  setModalOpen(true);
                }}
                className="flex cursor-pointer flex-col gap-1 rounded-xl border border-dashed border-gray-300 bg-gray-50/70 p-3 text-left transition hover:border-brand-400 hover:bg-brand-50/40 dark:border-gray-700 dark:bg-white/[0.02]"
              >
                <div className="flex items-center justify-between">
                  <span className="text-base">{f.icon}</span>
                  <Badge color="blue">{f.ratioLabel}</Badge>
                </div>
                <span className="text-xs font-semibold text-gray-800 dark:text-white/90">{f.name}</span>
                <span className="text-[11px] text-gray-500">{f.dimensionsLabel} · 5 MB</span>
              </button>
            ))}
          </div>

          {loadingSections ? (
            <Spinner />
          ) : adSections.length === 0 ? (
            <Empty icon="🧩">
              Nenhuma seção modular de publicidade configurada ainda. Clique em{" "}
              <strong>“＋ Nova seção de publicidade”</strong> para adicionar banners, colunas 1:1, carrosséis 3:4 ou modal fullpage.
            </Empty>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {adSections.map((sec) => {
                const cfg = getAdSectionConfig(sec);
                if (!cfg) return null;
                const fmt = AD_SECTION_FORMATS[cfg.format] || AD_SECTION_FORMATS.ad_banner;
                const siteObj = sites.find((s) => s.slug === sec.site);
                const firstImg = cfg.items?.find((it) => it.image)?.image || "";
                const placementDesc =
                  cfg.placement === "after_section" && cfg.after_section
                    ? `Após #${cfg.after_section}`
                    : PLACEMENT_LABEL[cfg.placement] || cfg.placement;

                return (
                  <div
                    key={sec.id}
                    className="flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.02]"
                  >
                    <div className="relative aspect-[16/7] bg-gray-100 dark:bg-gray-900">
                      {firstImg ? (
                        <img src={imgSrc(firstImg)} alt="" className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <div className="flex h-full items-center justify-center text-3xl">{fmt.icon}</div>
                      )}
                      <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1.5">
                        <Badge color={sec.visible !== false ? "success" : "gray"}>
                          {sec.visible !== false ? "No ar" : "Oculta"}
                        </Badge>
                        <Badge color="blue">{fmt.ratioLabel}</Badge>
                      </div>
                    </div>

                    <div className="flex flex-1 flex-col gap-2 p-4">
                      <div>
                        <p className="text-sm font-bold text-gray-900 dark:text-white/90">{sec.label}</p>
                        <p className="text-xs text-gray-500">
                          {fmt.icon} {fmt.name} · {cfg.items?.length || 0} criativo(s)
                          {cfg.format === "ad_vertical_grid" ? ` · ${cfg.columns || 2} col.` : ""}
                        </p>
                      </div>

                      <div className="space-y-1 text-xs text-gray-500">
                        <p>
                          <strong>LP:</strong> {siteObj?.name || sec.site} (<code>/lp/{sec.site}</code>)
                        </p>
                        <p>
                          <strong>Local:</strong> {placementDesc}
                        </p>
                      </div>

                      <div className="mt-auto flex flex-wrap gap-1.5 pt-2">
                        <Btn
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingSection(sec);
                            setModalOpen(true);
                          }}
                        >
                          Editar
                        </Btn>
                        <Btn size="sm" variant="ghost" onClick={() => toggleSectionVisibility(sec)}>
                          {sec.visible !== false ? "Ocultar" : "Ativar"}
                        </Btn>
                        <Btn size="sm" variant="ghost" onClick={() => removeSection(sec)}>
                          Excluir
                        </Btn>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* ESPAÇOS COMERCIAIS DA COLEÇÃO ANÚNCIOS */}
      <div className="space-y-6">
        {POS.map(([k, label, desc]) => {
          const l = filteredAds.filter((a) => a.data.posicao === k);
          return (
            <Card
              key={k}
              title={
                <>
                  {label}{" "}
                  <span className="ms-2 text-sm font-normal text-gray-500">{desc}</span>
                </>
              }
              actions={
                <Btn size="sm" variant="outline" to={newAdHref}>
                  ＋ Adicionar
                </Btn>
              }
            >
              {l.length === 0 ? (
                <Empty icon="🪧">Espaço disponível para venda.</Empty>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {l.map((a) => {
                    const [s, c] = adState(a);
                    const m = st(a.id);
                    return (
                      <Link
                        key={a.id}
                        href={cmsHref(`/c/anuncios/${a.id}`)}
                        className="overflow-hidden rounded-2xl border border-gray-200 transition hover:border-brand-300 dark:border-gray-800"
                      >
                        <div className="aspect-[16/7] bg-gray-100 dark:bg-gray-800">
                          {a.data.imagem && (
                            <img
                              src={imgSrc(a.data.imagem)}
                              alt=""
                              className="h-full w-full object-cover"
                              loading="lazy"
                            />
                          )}
                        </div>
                        <div className="space-y-2 p-4">
                          <div className="flex flex-wrap gap-1">
                            <Badge color={c}>{s}</Badge>
                            {a.data.pagamento && (
                              <Badge
                                color={
                                  a.data.pagamento === "Pago"
                                    ? "success"
                                    : a.data.pagamento === "Pendente"
                                      ? "error"
                                      : "gray"
                                }
                              >
                                {a.data.pagamento}
                              </Badge>
                            )}
                          </div>
                          <b className="block text-gray-800 dark:text-white/90">{a.title}</b>
                          <p className="text-xs text-gray-500">
                            {a.data.anunciante_nome || "Sem anunciante"} ·{" "}
                            {a.starts_at ? fmtDate(a.starts_at) : "início livre"} →{" "}
                            {a.ends_at ? fmtDate(a.ends_at) : "sem fim"}
                          </p>
                          <SiteChips sites={a.sites} all={sites} />
                          <p className="text-xs text-gray-500">
                            {m.v} visualizações · {m.c} cliques ·{" "}
                            {a.data.valor ? brl(Number(a.data.valor)) : "sem valor"}
                          </p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </Card>
          );
        })}
      </div>

      <AdSectionModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingSection(null);
        }}
        sites={sites}
        defaultSiteSlug={current || sites[0]?.slug || ""}
        editingSection={editingSection}
        onSaved={() => {
          loadAdSections();
        }}
      />

      <ConfirmDialog
        open={Boolean(sectionToDelete)}
        title="Remover seção de publicidade"
        confirmLabel="Remover"
        pending={deletingSection}
        danger
        onConfirm={() => {
          void confirmRemoveSection();
        }}
        onClose={() => setSectionToDelete(null)}
      >
        <p className="text-sm text-zinc-600">
          Deseja remover a seção de publicidade{" "}
          <strong>{sectionToDelete?.label}</strong> da landing page?
        </p>
      </ConfirmDialog>
    </>
  );
}
