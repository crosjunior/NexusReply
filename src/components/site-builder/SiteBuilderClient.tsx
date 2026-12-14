"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  applyLandingCollectionImportAction,
  previewLandingCollectionImportAction,
  saveInstitutionalLandingAction,
} from "@/app/app/site-builder/actions";
import {
  mergeCollectionIntoSections,
  type CollectionImportPreviewResult,
  type LandingSections,
  type LandingSeo,
  type TargetImportCollection,
} from "@/lib/site-builder/landing";

type EditorTab = "geral" | "destaque" | "colecoes" | "institucional" | "importar";

interface Props {
  landingId?: string;
  initialSlug: string;
  initialPublished: boolean;
  initialSeo: LandingSeo;
  initialSections: LandingSections;
  canEdit: boolean;
  migrationReady: boolean;
}

export function SiteBuilderClient({
  landingId: initialLandingId,
  initialSlug,
  initialPublished,
  initialSeo,
  initialSections,
  canEdit,
  migrationReady,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [tab, setTab] = useState<EditorTab>("geral");
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [landingId, setLandingId] = useState<string | undefined>(initialLandingId);
  const [slug, setSlug] = useState(initialSlug);
  const [isPublished, setIsPublished] = useState(initialPublished);
  const [seo, setSeo] = useState<LandingSeo>(initialSeo);
  const [sections, setSections] = useState<LandingSections>(initialSections);

  // Importação PDF/Planilha
  const [targetCollection, setTargetCollection] = useState<TargetImportCollection>("properties");
  const [importMode, setImportMode] = useState<"append" | "replace">("append");
  const [importPreview, setImportPreview] = useState<CollectionImportPreviewResult | null>(null);

  function handleSaveAll() {
    setFeedback(null);
    startTransition(async () => {
      const res = await saveInstitutionalLandingAction({
        id: landingId,
        slug,
        is_published: isPublished,
        seo,
        sections,
      });
      if (!res.ok || !res.data) {
        setFeedback({ ok: false, text: res.ok ? "Falha ao salvar." : res.error });
        return;
      }
      setLandingId(res.data.id);
      setSlug(res.data.slug);
      setFeedback({ ok: true, text: res.message ?? "Salvo com sucesso." });
      router.refresh();
    });
  }

  function handlePreviewUpload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFeedback(null);
    const formData = new FormData(e.currentTarget);
    formData.set("targetCollection", targetCollection);
    startTransition(async () => {
      const res = await previewLandingCollectionImportAction(formData);
      if (!res.ok || !res.data) {
        setFeedback({ ok: false, text: res.ok ? "Falha ao extrair arquivo." : res.error });
        return;
      }
      setImportPreview(res.data);
    });
  }

  function handleApplyImport() {
    if (!importPreview || importPreview.items.length === 0) return;
    setFeedback(null);

    const updatedLocal = mergeCollectionIntoSections(
      sections,
      importPreview.targetCollection,
      importPreview.items,
      importMode,
    );
    setSections(updatedLocal);

    if (!landingId) {
      setImportPreview(null);
      setFeedback({
        ok: true,
        text: `${importPreview.items.length} item(ns) aplicado(s) no rascunho. Clique em "Salvar alterações" para gravar no banco.`,
      });
      return;
    }

    startTransition(async () => {
      const res = await applyLandingCollectionImportAction({
        landingId,
        targetCollection: importPreview.targetCollection,
        items: importPreview.items,
        mode: importMode,
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setImportPreview(null);
      setFeedback({ ok: true, text: res.message ?? "Coleção atualizada." });
      router.refresh();
    });
  }

  if (!migrationReady) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        <p className="font-semibold">Migration 0039 pendente</p>
        <p className="mt-1 text-xs">
          Aplique <code>supabase/migrations/0039_institutional_landings.sql</code> no banco para salvar e publicar a
          landing institucional. Enquanto isso, a rota demonstrativa <code>/site/exemplo</code> permanece disponível.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Barra de status e ações */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span
            className={`rounded-full px-2.5 py-1 font-semibold ${
              isPublished ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-600"
            }`}
          >
            {isPublished ? "Publicada" : "Rascunho"}
          </span>
          <span className="text-zinc-500">
            URL pública: <code className="font-semibold text-zinc-800">/site/{slug}</code>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/site/${slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
          >
            Visualizar <ExternalLink className="h-3.5 w-3.5" />
          </a>
          {canEdit && (
            <button
              type="button"
              disabled={isPending}
              onClick={handleSaveAll}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" /> {isPending ? "Salvando..." : "Salvar alterações"}
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Abas */}
      <div className="flex flex-wrap gap-2 border-b border-zinc-200 pb-2">
        {(
          [
            { key: "geral", label: "Publicação, SEO & Hero" },
            { key: "destaque", label: "Destaque & Mapa 3D" },
            { key: "colecoes", label: "Coleções (Imóveis, Portfólio, Marcas)" },
            { key: "institucional", label: "História, Serviços & Rodapé" },
            { key: "importar", label: "Upload PDF / Planilha" },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === item.key ? "bg-indigo-600 text-white" : "bg-white text-zinc-600 hover:bg-zinc-100"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* ABA 1: PUBLICAÇÃO, SEO & HERO */}
      {tab === "geral" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <Globe className="h-4 w-4 text-indigo-600" /> Publicação & SEO
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-700">Slug público (/site/...)</label>
                <input
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-xs font-medium text-zinc-700">
                  <input
                    type="checkbox"
                    checked={isPublished}
                    onChange={(e) => setIsPublished(e.target.checked)}
                  />
                  Publicar página em /site/{slug}
                </label>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">Título SEO</label>
              <input
                value={seo.title}
                onChange={(e) => setSeo({ ...seo, title: e.target.value })}
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">Descrição SEO (Open Graph)</label>
              <textarea
                rows={2}
                value={seo.description}
                onChange={(e) => setSeo({ ...seo, description: e.target.value })}
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-700">Nome da Organização (JSON-LD)</label>
                <input
                  value={seo.organizationName}
                  onChange={(e) => setSeo({ ...seo, organizationName: e.target.value })}
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-700">Imagem Open Graph (URL)</label>
                <input
                  value={seo.ogImageUrl}
                  onChange={(e) => setSeo({ ...seo, ogImageUrl: e.target.value })}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-zinc-900">Cabeçalho & Contadores do Hero</h3>
              <button
                type="button"
                onClick={() =>
                  setSections({
                    ...sections,
                    hero: {
                      ...sections.hero,
                      stats: [...sections.hero.stats, { value: "[PREENCHER]", label: "Novo indicador" }],
                    },
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] font-semibold text-zinc-700"
              >
                <Plus className="h-3 w-3" /> Contador
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-700">Nome da marca no topo</label>
                <input
                  value={sections.header.brandName}
                  onChange={(e) =>
                    setSections({ ...sections, header: { ...sections.header, brandName: e.target.value } })
                  }
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-700">Botão fixo CTA</label>
                <input
                  value={sections.header.floatingCtaLabel}
                  onChange={(e) =>
                    setSections({ ...sections, header: { ...sections.header, floatingCtaLabel: e.target.value } })
                  }
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <p className="text-[11px] font-semibold text-zinc-500">Contadores exibidos na abertura</p>
              {sections.hero.stats.map((st, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    value={st.value}
                    onChange={(e) => {
                      const next = [...sections.hero.stats];
                      next[idx] = { ...next[idx], value: e.target.value };
                      setSections({ ...sections, hero: { ...sections.hero, stats: next } });
                    }}
                    placeholder="Valor"
                    className="w-32 rounded-xl border border-zinc-200 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    value={st.label}
                    onChange={(e) => {
                      const next = [...sections.hero.stats];
                      next[idx] = { ...next[idx], label: e.target.value };
                      setSections({ ...sections, hero: { ...sections.hero, stats: next } });
                    }}
                    placeholder="Rótulo"
                    className="flex-1 rounded-xl border border-zinc-200 px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setSections({
                        ...sections,
                        hero: {
                          ...sections.hero,
                          stats: sections.hero.stats.filter((_, i) => i !== idx),
                        },
                      })
                    }
                    className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ABA 2: DESTAQUE & MAPA 3D */}
      {tab === "destaque" && (
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-zinc-900">Seção de Destaque & Embed do Mapa 3D (P13)</h3>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={sections.featured.enabled}
                onChange={(e) =>
                  setSections({ ...sections, featured: { ...sections.featured, enabled: e.target.checked } })
                }
              />
              Exibir seção
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">Título do Destaque</label>
              <input
                value={sections.featured.title}
                onChange={(e) =>
                  setSections({ ...sections, featured: { ...sections.featured, title: e.target.value } })
                }
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">
                Slug do Mapa 3D (/mapa/<strong>mapSlug</strong>)
              </label>
              <input
                value={sections.featured.mapSlug}
                onChange={(e) =>
                  setSections({ ...sections, featured: { ...sections.featured, mapSlug: e.target.value.trim() } })
                }
                placeholder="ex.: exemplo ou slug-da-empresa"
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-700">Subtítulo do Destaque</label>
            <textarea
              rows={2}
              value={sections.featured.subtitle}
              onChange={(e) =>
                setSections({ ...sections, featured: { ...sections.featured, subtitle: e.target.value } })
              }
              className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-700">Ficha de Arquitetura</label>
            <textarea
              rows={3}
              value={sections.featured.architectureNotes}
              onChange={(e) =>
                setSections({ ...sections, featured: { ...sections.featured, architectureNotes: e.target.value } })
              }
              className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
            />
          </div>
        </div>
      )}

      {/* ABA 3: COLEÇÕES (IMÓVEIS, PORTFÓLIO, MARCAS) */}
      {tab === "colecoes" && (
        <div className="space-y-5">
          {/* Imóveis disponíveis */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-zinc-900">
                Imóveis Disponíveis ({sections.properties.items.length})
              </h3>
              <button
                type="button"
                onClick={() =>
                  setSections({
                    ...sections,
                    properties: {
                      ...sections.properties,
                      items: [
                        ...sections.properties.items,
                        {
                          id: `prop-${Date.now()}`,
                          title: "[PREENCHER] Novo Imóvel",
                          type: "Loja",
                          area_m2: "80 m²",
                          location: "Piso 1",
                          status: "Disponível",
                          summary: "",
                        },
                      ],
                    },
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" /> Adicionar imóvel
              </button>
            </div>
            <div className="space-y-2">
              {sections.properties.items.map((item, idx) => (
                <div key={item.id} className="grid gap-2 rounded-xl border border-zinc-100 bg-zinc-50 p-3 sm:grid-cols-12">
                  <input
                    value={item.title}
                    onChange={(e) => {
                      const next = [...sections.properties.items];
                      next[idx] = { ...next[idx], title: e.target.value };
                      setSections({ ...sections, properties: { ...sections.properties, items: next } });
                    }}
                    placeholder="Título"
                    className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs sm:col-span-4"
                  />
                  <input
                    value={item.type}
                    onChange={(e) => {
                      const next = [...sections.properties.items];
                      next[idx] = { ...next[idx], type: e.target.value };
                      setSections({ ...sections, properties: { ...sections.properties, items: next } });
                    }}
                    placeholder="Tipo"
                    className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs sm:col-span-2"
                  />
                  <input
                    value={item.area_m2}
                    onChange={(e) => {
                      const next = [...sections.properties.items];
                      next[idx] = { ...next[idx], area_m2: e.target.value };
                      setSections({ ...sections, properties: { ...sections.properties, items: next } });
                    }}
                    placeholder="Área"
                    className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs sm:col-span-2"
                  />
                  <input
                    value={item.location}
                    onChange={(e) => {
                      const next = [...sections.properties.items];
                      next[idx] = { ...next[idx], location: e.target.value };
                      setSections({ ...sections, properties: { ...sections.properties, items: next } });
                    }}
                    placeholder="Localização"
                    className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs sm:col-span-3"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setSections({
                        ...sections,
                        properties: {
                          ...sections.properties,
                          items: sections.properties.items.filter((_, i) => i !== idx),
                        },
                      })
                    }
                    className="flex items-center justify-center rounded-lg text-zinc-400 hover:bg-rose-50 hover:text-rose-600 sm:col-span-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Portfólio / Incorporações */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-zinc-900">
                Portfólio & Incorporações ({sections.portfolio.items.length})
              </h3>
              <button
                type="button"
                onClick={() =>
                  setSections({
                    ...sections,
                    portfolio: {
                      ...sections.portfolio,
                      items: [
                        ...sections.portfolio.items,
                        {
                          id: `port-${Date.now()}`,
                          name: "[PREENCHER] Novo Empreendimento",
                          category: "Comercial",
                          status: "Em comercialização",
                          location: "",
                          summary: "",
                          imageUrl: "",
                        },
                      ],
                    },
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" /> Adicionar projeto
              </button>
            </div>
            <div className="space-y-2">
              {sections.portfolio.items.map((item, idx) => (
                <div key={item.id} className="grid gap-2 rounded-xl border border-zinc-100 bg-zinc-50 p-3 sm:grid-cols-12">
                  <input
                    value={item.name}
                    onChange={(e) => {
                      const next = [...sections.portfolio.items];
                      next[idx] = { ...next[idx], name: e.target.value };
                      setSections({ ...sections, portfolio: { ...sections.portfolio, items: next } });
                    }}
                    placeholder="Nome"
                    className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs sm:col-span-4"
                  />
                  <input
                    value={item.category}
                    onChange={(e) => {
                      const next = [...sections.portfolio.items];
                      next[idx] = { ...next[idx], category: e.target.value };
                      setSections({ ...sections, portfolio: { ...sections.portfolio, items: next } });
                    }}
                    placeholder="Categoria"
                    className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs sm:col-span-3"
                  />
                  <input
                    value={item.status}
                    onChange={(e) => {
                      const next = [...sections.portfolio.items];
                      next[idx] = { ...next[idx], status: e.target.value };
                      setSections({ ...sections, portfolio: { ...sections.portfolio, items: next } });
                    }}
                    placeholder="Status"
                    className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs sm:col-span-4"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setSections({
                        ...sections,
                        portfolio: {
                          ...sections.portfolio,
                          items: sections.portfolio.items.filter((_, i) => i !== idx),
                        },
                      })
                    }
                    className="flex items-center justify-center rounded-lg text-zinc-400 hover:bg-rose-50 hover:text-rose-600 sm:col-span-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ABA 4: HISTÓRIA, SERVIÇOS & RODAPÉ */}
      {tab === "institucional" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-3">
            <h3 className="text-sm font-bold text-zinc-900">História & Programa ESG</h3>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">Narrativa institucional</label>
              <textarea
                rows={4}
                value={sections.history.narrative}
                onChange={(e) =>
                  setSections({ ...sections, history: { ...sections.history, narrative: e.target.value } })
                }
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">Título ESG / Social</label>
              <input
                value={sections.history.esgTitle}
                onChange={(e) =>
                  setSections({ ...sections, history: { ...sections.history, esgTitle: e.target.value } })
                }
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">Descrição ESG / Social</label>
              <textarea
                rows={3}
                value={sections.history.esgDescription}
                onChange={(e) =>
                  setSections({ ...sections, history: { ...sections.history, esgDescription: e.target.value } })
                }
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-3">
            <h3 className="text-sm font-bold text-zinc-900">Rodapé & Contato</h3>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">Razão Social / Nome</label>
              <input
                value={sections.footer.companyLegalName}
                onChange={(e) =>
                  setSections({ ...sections, footer: { ...sections.footer, companyLegalName: e.target.value } })
                }
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">Endereço</label>
              <input
                value={sections.footer.address}
                onChange={(e) =>
                  setSections({ ...sections, footer: { ...sections.footer, address: e.target.value } })
                }
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-700">Telefone</label>
                <input
                  value={sections.footer.phone}
                  onChange={(e) =>
                    setSections({ ...sections, footer: { ...sections.footer, phone: e.target.value } })
                  }
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-700">E-mail</label>
                <input
                  value={sections.footer.email}
                  onChange={(e) =>
                    setSections({ ...sections, footer: { ...sections.footer, email: e.target.value } })
                  }
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ABA 5: UPLOAD PDF / PLANILHA COM PRÉ-VISUALIZAÇÃO */}
      {tab === "importar" && (
        <div className="space-y-4">
          <form
            onSubmit={handlePreviewUpload}
            className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-4"
          >
            <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <FileSpreadsheet className="h-4 w-4 text-indigo-600" /> Atualizar Coleção via PDF ou Planilha (XLSX / CSV)
            </h3>
            <p className="text-xs text-zinc-500">
              Envie um arquivo <code>.xlsx</code>, <code>.csv</code> ou <code>.pdf</code> (reaproveita os extratores do
              P1). Você verá a pré-visualização dos itens extraídos antes de mesclar ou substituir a coleção.
            </p>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-700">Coleção de destino</label>
                <select
                  value={targetCollection}
                  onChange={(e) => setTargetCollection(e.target.value as TargetImportCollection)}
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                >
                  <option value="properties">Imóveis Disponíveis (properties)</option>
                  <option value="portfolio">Portfólio / Incorporações (portfolio)</option>
                  <option value="stats">Contadores do Hero (stats)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-700">Modo de aplicação</label>
                <select
                  value={importMode}
                  onChange={(e) => setImportMode(e.target.value as "append" | "replace")}
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                >
                  <option value="append">Adicionar aos existentes</option>
                  <option value="replace">Substituir coleção</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-700">Arquivo (.xlsx, .csv, .pdf)</label>
                <input
                  type="file"
                  name="file"
                  accept=".xlsx,.csv,.pdf"
                  required
                  className="block w-full rounded-xl border border-zinc-200 bg-zinc-50 p-1.5 text-xs"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isPending || !canEdit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" /> {isPending ? "Extraindo..." : "Extrair e pré-visualizar"}
            </button>
          </form>

          {importPreview && (
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-zinc-900">
                    Pré-visualização ({importPreview.items.length} item(ns) para {importPreview.targetCollection})
                  </h4>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setImportPreview(null)}
                    className="rounded-xl border border-zinc-200 px-3 py-1.5 text-xs text-zinc-600"
                  >
                    Descartar
                  </button>
                  <button
                    type="button"
                    disabled={importPreview.items.length === 0 || isPending}
                    onClick={handleApplyImport}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Confirmar importação
                  </button>
                </div>
              </div>

              {importPreview.errors.length > 0 && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  {importPreview.errors.join(" ")}
                </div>
              )}

              {importPreview.items.length > 0 && (
                <pre className="max-h-72 overflow-auto rounded-xl bg-zinc-50 p-3 text-[11px] text-zinc-700">
                  {JSON.stringify(importPreview.items, null, 2)}
                </pre>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
