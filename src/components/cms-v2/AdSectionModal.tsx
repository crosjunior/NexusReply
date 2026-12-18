"use client";

import { useEffect, useMemo, useState } from "react";
import { cmsApi } from "@/lib/cms-v2/api-client";
import { toast } from "@/lib/cms-v2/store";
import type { Section, Site } from "@/lib/cms-v2/types";
import {
  AD_FORMAT_LIST,
  AD_SECTION_FORMATS,
  getAdSectionConfig,
  type AdSectionConfig,
  type AdSectionFormat,
  type AdSectionItem,
  type AdSectionPlacement,
} from "@/lib/cms-v2/ad-sections";
import { ImageInput } from "./fields";
import { Badge, Btn, cn, inputCls, Label, Modal, Toggle } from "./ui";

function makeItem(): AdSectionItem {
  return {
    id: `ad_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    image: "",
    title: "",
    subtitle: "",
    advertiser: "",
    link: "",
    cta_label: "Ver detalhes",
    active: true,
  };
}

function slugKey(label: string, format: AdSectionFormat): string {
  const base = (label || format)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return `pub-${base || "anuncio"}`;
}

export function AdSectionModal({
  open,
  onClose,
  sites,
  defaultSiteSlug,
  editingSection,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  sites: Site[];
  defaultSiteSlug: string;
  editingSection: Section | null;
  onSaved: (saved: Section) => void;
}) {
  const [siteSlug, setSiteSlug] = useState(defaultSiteSlug || sites[0]?.slug || "");
  const [format, setFormat] = useState<AdSectionFormat>("ad_banner");
  const [label, setLabel] = useState("");
  const [heading, setHeading] = useState("");
  const [visible, setVisible] = useState(true);
  const [placement, setPlacement] = useState<AdSectionPlacement>("after_hero");
  const [afterSection, setAfterSection] = useState("");
  const [columns, setColumns] = useState<1 | 2>(2);
  const [autoplaySeconds, setAutoplaySeconds] = useState<number>(6);
  const [dismissMode, setDismissMode] = useState<"session" | "always">("session");
  const [showSponsoredBadge, setShowSponsoredBadge] = useState(true);
  const [items, setItems] = useState<AdSectionItem[]>([makeItem()]);
  const [siteSections, setSiteSections] = useState<Section[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingSection) {
      const cfg = getAdSectionConfig(editingSection);
      setSiteSlug(editingSection.site);
      setFormat(cfg?.format || "ad_banner");
      setLabel(editingSection.label || "");
      setHeading(String(editingSection.data?.title || ""));
      setVisible(editingSection.visible !== false);
      setPlacement(cfg?.placement || (cfg?.format === "ad_fullpage_modal" ? "opening_modal" : "after_hero"));
      setAfterSection(cfg?.after_section || "");
      setColumns(cfg?.columns === 1 ? 1 : 2);
      setAutoplaySeconds(Number(cfg?.autoplay_seconds ?? 6));
      setDismissMode(cfg?.dismiss_mode === "always" ? "always" : "session");
      setShowSponsoredBadge(cfg?.show_sponsored_badge !== false);
      setItems(
        Array.isArray(cfg?.items) && cfg.items.length > 0
          ? cfg.items.map((it) => ({ ...makeItem(), ...it }))
          : [makeItem()],
      );
    } else {
      const initialSite = defaultSiteSlug || sites[0]?.slug || "";
      setSiteSlug(initialSite);
      setFormat("ad_banner");
      setLabel("");
      setHeading("");
      setVisible(true);
      setPlacement("after_hero");
      setAfterSection("");
      setColumns(2);
      setAutoplaySeconds(6);
      setDismissMode("session");
      setShowSponsoredBadge(true);
      setItems([makeItem()]);
    }
  }, [open, editingSection, defaultSiteSlug, sites]);

  useEffect(() => {
    if (!open || !siteSlug) return;
    let alive = true;
    cmsApi
      .sections(siteSlug)
      .then((list) => {
        if (!alive) return;
        setSiteSections(
          [...list]
            .filter((s) => !editingSection || s.id !== editingSection.id)
            .sort((a, b) => (a.sort || 0) - (b.sort || 0)),
        );
      })
      .catch(() => {
        if (alive) setSiteSections([]);
      });
    return () => {
      alive = false;
    };
  }, [open, siteSlug, editingSection]);

  const meta = AD_SECTION_FORMATS[format];

  // Keep item count within format limits when format changes
  useEffect(() => {
    if (!open) return;
    if (format === "ad_fullpage_modal") {
      setPlacement("opening_modal");
    } else if (placement === "opening_modal") {
      setPlacement("after_hero");
    }
    setItems((prev) => {
      const trimmed = prev.slice(0, meta.maxItems);
      return trimmed.length > 0 ? trimmed : [makeItem()];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format]);

  const updateItem = (idx: number, patch: Partial<AdSectionItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const moveItem = (idx: number, dir: -1 | 1) => {
    setItems((prev) => {
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const canAddMore = items.length < meta.maxItems;
  const activeCount = useMemo(() => items.filter((i) => i.image?.trim()).length, [items]);

  const handleSave = async () => {
    if (!siteSlug) {
      toast("Selecione a landing page do empreendimento.", "error");
      return;
    }
    const validItems = items.filter((i) => i.image?.trim());
    if (validItems.length === 0) {
      toast("Adicione ao menos 1 imagem de anúncio antes de salvar.", "error");
      return;
    }
    if (placement === "after_section" && !afterSection) {
      toast("Escolha após qual seção da página este bloco deve aparecer.", "error");
      return;
    }

    const sectionLabel = label.trim() || `${meta.name}`;
    const adConfig: AdSectionConfig = {
      format,
      placement: meta.isFullpage ? "opening_modal" : placement,
      after_section: placement === "after_section" ? afterSection : "",
      columns: format === "ad_vertical_grid" ? columns : undefined,
      autoplay_seconds:
        format === "ad_banner_carousel" || format === "ad_horizontal_carousel"
          ? Math.max(0, Number(autoplaySeconds) || 0)
          : undefined,
      dismiss_mode: meta.isFullpage ? dismissMode : undefined,
      show_sponsored_badge: showSponsoredBadge,
      items: validItems,
    };

    const placementForApi = meta.isFullpage
      ? "top"
      : placement === "after_section"
        ? "after_section"
        : placement;

    const payload: Record<string, any> = {
      ...(editingSection ? { id: editingSection.id, key: editingSection.key, sort: editingSection.sort } : {}),
      site: siteSlug,
      key: editingSection?.key || slugKey(sectionLabel, format),
      label: sectionLabel,
      type: format === "ad_banner" || format === "ad_banner_carousel" ? "banner" : "cards",
      visible,
      placement: placementForApi,
      after_section: placement === "after_section" ? afterSection : undefined,
      data: {
        ...(editingSection?.data || {}),
        title: heading.trim(),
        is_custom_object: true,
        object_type: format,
        placement: adConfig.placement,
        after_section: adConfig.after_section,
        extra: {
          is_custom_object: true,
          object_type: format,
          placement: adConfig.placement,
          after_section: adConfig.after_section,
        },
        _ad_section: adConfig,
      },
    };

    setSaving(true);
    try {
      const saved = await cmsApi.saveSection(payload);
      toast(editingSection ? "Seção de publicidade atualizada!" : "Seção de publicidade adicionada à LP!");
      onSaved(saved);
      onClose();
    } catch (e: any) {
      toast("Erro ao salvar seção: " + (e?.message || String(e)), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingSection ? "Editar seção de publicidade" : "Nova seção de publicidade na Landing Page"}
      wide
    >
      <div className="space-y-6">
        {/* 1. Escolha o formato do objeto de publicidade */}
        <div>
          <Label>1. Escolha o formato da seção de publicidade</Label>
          <div className="mt-2 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {AD_FORMAT_LIST.map((f) => {
              const selected = format === f.format;
              return (
                <button
                  key={f.format}
                  type="button"
                  onClick={() => setFormat(f.format)}
                  className={cn(
                    "flex cursor-pointer flex-col items-start gap-1 rounded-xl border p-3 text-left transition",
                    selected
                      ? "border-brand-500 bg-brand-50/70 ring-1 ring-brand-500 dark:bg-brand-500/15"
                      : "border-gray-200 hover:border-gray-300 dark:border-gray-800 dark:hover:border-gray-700",
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-lg">{f.icon}</span>
                    <Badge color={selected ? "blue" : "gray"}>{f.ratioLabel}</Badge>
                  </div>
                  <p className="text-sm font-semibold text-gray-900 dark:text-white/95">{f.name}</p>
                  <p className="text-xs leading-snug text-gray-500 dark:text-gray-400">{f.shortDesc}</p>
                  <span className="mt-1 text-[11px] font-medium text-brand-700 dark:text-brand-300">
                    {f.dimensionsLabel} · máx. 5 MB
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Empreendimento & Posicionamento na LP */}
        <div className="grid gap-4 rounded-2xl border border-gray-200 bg-gray-50/70 p-4 dark:border-gray-800 dark:bg-white/[0.02] md:grid-cols-2">
          <div>
            <Label htmlFor="ad-sec-site">Empreendimento / Landing Page *</Label>
            <select
              id="ad-sec-site"
              className={inputCls}
              value={siteSlug}
              disabled={Boolean(editingSection)}
              onChange={(e) => {
                setSiteSlug(e.target.value);
                setAfterSection("");
              }}
            >
              {sites.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.name} (/lp/{s.slug})
                </option>
              ))}
            </select>
          </div>

          <div>
            <Label htmlFor="ad-sec-label">Nome interno da seção *</Label>
            <input
              id="ad-sec-label"
              className={inputCls}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={`Ex: ${meta.name} — Campanha Atual`}
            />
          </div>

          {!meta.isFullpage ? (
            <>
              <div>
                <Label htmlFor="ad-sec-place">Onde esta seção aparece na página *</Label>
                <select
                  id="ad-sec-place"
                  className={inputCls}
                  value={placement}
                  onChange={(e) => setPlacement(e.target.value as AdSectionPlacement)}
                >
                  <option value="after_hero">⭐ Logo após o Hero (topo da página)</option>
                  <option value="after_section">📍 Logo após uma seção específica…</option>
                  <option value="before_footer">⬇️ Fim da página (antes do rodapé)</option>
                  <option value="top">⬆️ Primeiro bloco no topo da página</option>
                </select>
              </div>

              {placement === "after_section" ? (
                <div>
                  <Label htmlFor="ad-sec-after">Inserir logo após qual seção?</Label>
                  <select
                    id="ad-sec-after"
                    className={inputCls}
                    value={afterSection}
                    onChange={(e) => setAfterSection(e.target.value)}
                  >
                    <option value="">Selecione a seção da LP…</option>
                    {siteSections.map((s) => (
                      <option key={s.id} value={s.key}>
                        {s.label || s.key} (#{s.key}
                        {s.visible ? "" : " · oculta"})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <Label htmlFor="ad-sec-heading">Título visível acima da seção (opcional)</Label>
                  <input
                    id="ad-sec-heading"
                    className={inputCls}
                    value={heading}
                    onChange={(e) => setHeading(e.target.value)}
                    placeholder="Deixe vazio para exibir somente os criativos"
                  />
                </div>
              )}

              {placement === "after_section" && (
                <div className="md:col-span-2">
                  <Label htmlFor="ad-sec-heading-2">Título visível acima da seção (opcional)</Label>
                  <input
                    id="ad-sec-heading-2"
                    className={inputCls}
                    value={heading}
                    onChange={(e) => setHeading(e.target.value)}
                    placeholder="Ex: Destaques e Ofertas Especiais (opcional)"
                  />
                </div>
              )}
            </>
          ) : (
            <div className="md:col-span-2">
              <Label htmlFor="ad-sec-dismiss">Frequência de exibição do Fullpage Modal</Label>
              <select
                id="ad-sec-dismiss"
                className={inputCls}
                value={dismissMode}
                onChange={(e) => setDismissMode(e.target.value as "session" | "always")}
              >
                <option value="session">1 vez por visita/sessão do visitante (recomendado)</option>
                <option value="always">Sempre que a landing page for aberta</option>
              </select>
              <p className="mt-1 text-xs text-gray-500">
                Ao abrir o site, o anúncio ocupa a tela inteira com botão visível de fechar (×), tecla ESC e link para o detalhe.
              </p>
            </div>
          )}

          {/* Opções específicas do formato */}
          {format === "ad_vertical_grid" && (
            <div>
              <Label>Layout das colunas (1 a 5 anúncios · 1:1)</Label>
              <div className="mt-1 flex gap-2">
                {([1, 2] as const).map((c) => (
                  <Btn
                    key={c}
                    size="sm"
                    variant={columns === c ? "primary" : "outline"}
                    onClick={() => setColumns(c)}
                  >
                    {c === 1 ? "1 coluna vertical" : "2 colunas"}
                  </Btn>
                ))}
              </div>
            </div>
          )}

          {(format === "ad_banner_carousel" || format === "ad_horizontal_carousel") && (
            <div>
              <Label htmlFor="ad-sec-autoplay">Rotação automática (segundos · 0 = manual)</Label>
              <input
                id="ad-sec-autoplay"
                type="number"
                min={0}
                max={30}
                className={inputCls}
                value={autoplaySeconds}
                onChange={(e) => setAutoplaySeconds(Number(e.target.value))}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-5 pt-2 md:col-span-2">
            <Toggle checked={visible} onChange={setVisible} label={visible ? "Seção publicada na LP" : "Seção oculta"} />
            <Toggle
              checked={showSponsoredBadge}
              onChange={setShowSponsoredBadge}
              label="Exibir selo discreto 'Publicidade'"
            />
          </div>
        </div>

        {/* 3. Criativos / Anúncios da seção */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white/90">
                3. Criativos da seção ({activeCount}/{items.length} com imagem · limite {meta.maxItems})
              </h3>
              <p className="text-xs text-gray-500">
                Especificação: <strong>{meta.dimensionsLabel}</strong> ({meta.ratioLabel}) · máx. <strong>5 MB</strong>. Imagens maiores abrem a ferramenta de corte ou são comprimidas automaticamente.
              </p>
            </div>
            {canAddMore && (
              <Btn size="sm" variant="outline" onClick={() => setItems((prev) => [...prev, makeItem()])}>
                ＋ Adicionar anúncio
              </Btn>
            )}
          </div>

          <div className="space-y-3">
            {items.map((item, idx) => (
              <div
                key={item.id}
                className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-white/[0.02]"
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wide text-gray-500">
                    Anúncio #{idx + 1}
                  </span>
                  <div className="flex items-center gap-1">
                    {items.length > 1 && (
                      <>
                        <Btn size="sm" variant="ghost" onClick={() => moveItem(idx, -1)} title="Subir">
                          ↑
                        </Btn>
                        <Btn size="sm" variant="ghost" onClick={() => moveItem(idx, 1)} title="Descer">
                          ↓
                        </Btn>
                        <Btn
                          size="sm"
                          variant="ghost"
                          onClick={() => setItems((prev) => prev.filter((_, j) => j !== idx))}
                          title="Remover"
                        >
                          ✕
                        </Btn>
                      </>
                    )}
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <Label>Imagem do anúncio *</Label>
                    <ImageInput
                      value={item.image}
                      onChange={(url) => updateItem(idx, { image: url })}
                      imageSpec={meta.imageSpec}
                    />
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <Label>Link de destino / detalhe do anúncio</Label>
                      <input
                        className={inputCls}
                        value={item.link || ""}
                        onChange={(e) => updateItem(idx, { link: e.target.value })}
                        placeholder="https://… ou #secao"
                      />
                    </div>
                    <div>
                      <Label>Anunciante / Marca</Label>
                      <input
                        className={inputCls}
                        value={item.advertiser || ""}
                        onChange={(e) => updateItem(idx, { advertiser: e.target.value })}
                        placeholder="Ex: Loja ou Marca patrocinadora"
                      />
                    </div>
                    <div>
                      <Label>Título / Alt text (acessibilidade e legenda opcional)</Label>
                      <input
                        className={inputCls}
                        value={item.title || ""}
                        onChange={(e) => updateItem(idx, { title: e.target.value })}
                        placeholder="Ex: Natal Mágico — Concorra a prêmios"
                      />
                    </div>
                    <div>
                      <Label>Texto do botão (opcional)</Label>
                      <input
                        className={inputCls}
                        value={item.cta_label || ""}
                        onChange={(e) => updateItem(idx, { cta_label: e.target.value })}
                        placeholder="Ex: Ver detalhes"
                      />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-800">
          <Btn variant="outline" onClick={onClose} disabled={saving}>
            Cancelar
          </Btn>
          <Btn onClick={handleSave} disabled={saving}>
            {saving ? "Salvando…" : editingSection ? "Salvar alterações" : "Publicar seção na LP"}
          </Btn>
        </div>
      </div>
    </Modal>
  );
}
