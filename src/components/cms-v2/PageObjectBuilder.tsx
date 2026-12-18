"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { cmsApi } from "@/lib/cms-v2/api-client";
import { toast, useCmsHref, useMeta } from "@/lib/cms-v2/store";
import { slugify, type Section, type SectionType, type Site } from "@/lib/cms-v2/types";
import { ImageInput } from "./fields";
import { Badge, Btn, cn, inputCls, Label, Modal, Toggle } from "./ui";

export type PageObjectKind =
  | "hero"
  | "banner"
  | "carrossel"
  | "textos"
  | "icones_diferenciais"
  | "informacoes"
  | "eventos"
  | "marcas_logos"
  | "lojas_diretorio"
  | "galeria"
  | "mapa_3d"
  | "faq"
  | "cta_formulario";

export type PlacementOption = "top" | "after_hero" | "after_section" | "before_footer" | "custom";

export interface PageObjectCatalogItem {
  kind: PageObjectKind;
  label: string;
  icon: string;
  desc: string;
  sectionType: SectionType;
  defaultKey: string;
  collectionKey?: string;
  matchKeys: RegExp;
  defaults: {
    kicker?: string;
    title: string;
    lead: string;
    icon: string;
    cta_label?: string;
    cta_url?: string;
  };
}

export const PAGE_OBJECT_CATALOG: PageObjectCatalogItem[] = [
  {
    kind: "hero",
    label: "Hero / Destaque Principal",
    icon: "🌟",
    desc: "Capa principal com título de impacto, subtítulo, imagem de fundo e botão CTA.",
    sectionType: "banner",
    defaultKey: "hero-destaque",
    matchKeys: /^(hero|topo|inicio|capa)/i,
    defaults: {
      kicker: "Destaque",
      title: "Bem-vindo ao empreendimento",
      lead: "Apresente o conceito, diferenciais e chamada principal logo na entrada da página.",
      icon: "🌟",
      cta_label: "Saiba mais",
      cta_url: "#contato",
    },
  },
  {
    kind: "banner",
    label: "Banner Promocional",
    icon: "🏞️",
    desc: "Faixa visual de largura total com imagem, chamada e botão de ação.",
    sectionType: "banner",
    defaultKey: "banner-promocional",
    collectionKey: "anuncios",
    matchKeys: /(banner|faixa|destaque|campanha)/i,
    defaults: {
      kicker: "Campanha",
      title: "Novidades e campanhas",
      lead: "Destaque campanhas sazonais, inaugurações ou ações especiais.",
      icon: "🏞️",
      cta_label: "Ver campanha",
      cta_url: "#contato",
    },
  },
  {
    kind: "carrossel",
    label: "Carrossel de Slides",
    icon: "🎠",
    desc: "Slides rotativos com imagens e legendas gerenciados na coleção de carrosséis.",
    sectionType: "collection",
    defaultKey: "carrossel",
    collectionKey: "carrosseis",
    matchKeys: /(carrossel|carousel|slider|slides)/i,
    defaults: {
      kicker: "Destaques",
      title: "Galeria em destaque",
      lead: "Exiba fotos, novidades e vitrines em formato de carrossel.",
      icon: "🎠",
    },
  },
  {
    kind: "textos",
    label: "Seção de Textos e Imagem",
    icon: "📝",
    desc: "Bloco editorial com título, subtítulo, texto rico, imagem lateral e CTA.",
    sectionType: "text_image",
    defaultKey: "sobre-bloco",
    matchKeys: /(sobre|texto|historia|institucional|conceito|grupo)/i,
    defaults: {
      kicker: "Sobre",
      title: "Conheça nossa história",
      lead: "Conte os diferenciais, arquitetura e proposta de valor do empreendimento.",
      icon: "📝",
      cta_label: "Fale conosco",
      cta_url: "#contato",
    },
  },
  {
    kind: "icones_diferenciais",
    label: "Ícones e Diferenciais",
    icon: "✨",
    desc: "Grade de cards com ícones, números e diferenciais competitivos.",
    sectionType: "cards",
    defaultKey: "diferenciais",
    collectionKey: "diferenciais",
    matchKeys: /(diferencia|motivo|icone|destaque|vantagen|numero|influencia)/i,
    defaults: {
      kicker: "Por que escolher",
      title: "Nossos diferenciais",
      lead: "Destaque os principais atributos e serviços exclusivos.",
      icon: "✨",
    },
  },
  {
    kind: "informacoes",
    label: "Informações e Horários",
    icon: "ℹ️",
    desc: "Bloco de informações úteis: endereço, horários, serviços e estacionamento.",
    sectionType: "text_image",
    defaultKey: "informacoes",
    matchKeys: /(info|horario|servico|localizacao|estacionamento|acesso)/i,
    defaults: {
      kicker: "Informações úteis",
      title: "Horários e como chegar",
      lead: "Funcionamento, serviços ao visitante e facilidades disponíveis.",
      icon: "ℹ️",
      cta_label: "Ver localização",
      cta_url: "#mapa",
    },
  },
  {
    kind: "eventos",
    label: "Agenda de Eventos",
    icon: "📅",
    desc: "Lista automática dos eventos publicados para este empreendimento.",
    sectionType: "collection",
    defaultKey: "eventos",
    collectionKey: "eventos",
    matchKeys: /(evento|agenda|programacao|noticia|imprensa)/i,
    defaults: {
      kicker: "Programação",
      title: "Próximos eventos",
      lead: "Acompanhe a agenda cultural, lançamentos e atrações.",
      icon: "📅",
    },
  },
  {
    kind: "marcas_logos",
    label: "Marcas e Logos",
    icon: "🏷️",
    desc: "Vitrine de marcas confirmadas e logotipos oficiais do empreendimento.",
    sectionType: "collection",
    defaultKey: "marcas",
    collectionKey: "marcas",
    matchKeys: /(marca|logo|ancora|parceiro)/i,
    defaults: {
      kicker: "Grandes nomes",
      title: "Marcas presentes",
      lead: "Confira as marcas e operações âncoras do empreendimento.",
      icon: "🏷️",
    },
  },
  {
    kind: "lojas_diretorio",
    label: "Diretório de Lojas",
    icon: "🏬",
    desc: "Catálogo pesquisável de lojas, pisos, segmentos e empresas.",
    sectionType: "collection",
    defaultKey: "lojas",
    collectionKey: "lojas",
    matchKeys: /(loja|diretorio|operaco|empresa|piso)/i,
    defaults: {
      kicker: "Guia completo",
      title: "Lojas e operações",
      lead: "Encontre lojas, gastronomia e serviços por piso ou categoria.",
      icon: "🏬",
    },
  },
  {
    kind: "galeria",
    label: "Galeria de Fotos",
    icon: "🖼️",
    desc: "Mosaico de fotos com legendas e visualização ampliada.",
    sectionType: "gallery",
    defaultKey: "galeria",
    collectionKey: "carrosseis",
    matchKeys: /(galeria|foto|imagens|ambientes)/i,
    defaults: {
      kicker: "Imagens",
      title: "Galeria de fotos",
      lead: "Explore os ambientes, fachadas e espaços internos.",
      icon: "🖼️",
    },
  },
  {
    kind: "mapa_3d",
    label: "Mapa / Tour 3D",
    icon: "🗺️",
    desc: "Seção dedicada ao mapa interativo, plantas de pisos ou tour virtual 3D.",
    sectionType: "banner",
    defaultKey: "mapa-3d",
    matchKeys: /(mapa|3d|maquete|planta|tour)/i,
    defaults: {
      kicker: "Explore o espaço",
      title: "Mapa interativo e pisos",
      lead: "Navegue pelos pavimentos e conheça a distribuição das operações.",
      icon: "🗺️",
      cta_label: "Explorar mapa 3D",
      cta_url: "#mapa-3d",
    },
  },
  {
    kind: "faq",
    label: "Perguntas Frequentes (FAQ)",
    icon: "❓",
    desc: "Lista expansível de dúvidas frequentes conectada à coleção de FAQ.",
    sectionType: "collection",
    defaultKey: "duvidas",
    collectionKey: "faq",
    matchKeys: /(faq|duvida|pergunta)/i,
    defaults: {
      kicker: "Tire suas dúvidas",
      title: "Perguntas frequentes",
      lead: "Respostas rápidas sobre funcionamento, acesso e oportunidades comerciais.",
      icon: "❓",
    },
  },
  {
    kind: "cta_formulario",
    label: "CTA / Formulário Comercial",
    icon: "📣",
    desc: "Chamada de conversão com botão para formulário de contato ou WhatsApp.",
    sectionType: "banner",
    defaultKey: "cta-comercial",
    matchKeys: /(cta|contato|comercial|form|lead)/i,
    defaults: {
      kicker: "Fale com a equipe",
      title: "Quer trazer sua marca para cá?",
      lead: "Entre em contato com nosso time comercial e receba a apresentação completa.",
      icon: "📣",
      cta_label: "Falar com o comercial",
      cta_url: "#contato",
    },
  },
];

export const QUICK_COLLECTION_LINKS: Array<{ key: string; label: string; icon: string }> = [
  { key: "carrosseis", label: "Carrossel / Galeria", icon: "🎠" },
  { key: "anuncios", label: "Banners / Publicidade", icon: "📣" },
  { key: "eventos", label: "Eventos", icon: "📅" },
  { key: "marcas", label: "Marcas e Logos", icon: "🏷️" },
  { key: "lojas", label: "Lojas e Empresas", icon: "🏬" },
  { key: "diferenciais", label: "Diferenciais", icon: "✨" },
  { key: "faq", label: "FAQ", icon: "❓" },
  { key: "noticias", label: "Notícias", icon: "📰" },
];

export function matchCatalogItemForSection(section: Section): PageObjectCatalogItem | undefined {
  const objectType = section.data?.object_type || section.data?.extra?.object_type;
  if (objectType) {
    const exact = PAGE_OBJECT_CATALOG.find((c) => c.kind === objectType);
    if (exact) return exact;
  }
  const sourceCol = section.source?.collection;
  if (sourceCol) {
    const byCol = PAGE_OBJECT_CATALOG.find((c) => c.collectionKey === sourceCol);
    if (byCol) return byCol;
  }
  return PAGE_OBJECT_CATALOG.find((c) => c.matchKeys.test(section.key) || c.matchKeys.test(section.label));
}

export function PageObjectQuickLinks({ site }: { site: Site }) {
  const cmsHref = useCmsHref();
  const { collections } = useMeta();
  const availableKeys = useMemo(() => new Set(collections.map((c) => c.key)), [collections]);

  const links = QUICK_COLLECTION_LINKS.filter((l) => availableKeys.has(l.key));
  if (!links.length) return null;

  return (
    <div className="mb-4 rounded-xl border border-gray-200 bg-gray-50/80 p-3.5 dark:border-gray-800 dark:bg-white/[0.02]">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">
          Acesso rápido às coleções desta página
        </p>
        <span className="text-xs text-gray-400">Filtrado automaticamente para {site.name}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {links.map((item) => (
          <Link
            key={item.key}
            href={cmsHref(`/c/${item.key}?site=${encodeURIComponent(site.slug)}`)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 transition hover:border-brand-400 hover:text-brand-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:border-brand-500 dark:hover:text-brand-400"
          >
            <span aria-hidden>{item.icon}</span>
            <span>{item.label}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function InlineSectionEditor({
  section,
  onSaved,
  onCancel,
  onOpenFullModal,
}: {
  section: Section;
  onSaved: () => void;
  onCancel: () => void;
  onOpenFullModal: () => void;
}) {
  const d = section.data || {};
  const [label, setLabel] = useState(section.label || "");
  const [title, setTitle] = useState(String(d.title || ""));
  const [kicker, setKicker] = useState(String(d.kicker || ""));
  const [lead, setLead] = useState(String(d.lead || d.body || ""));
  const [icon, setIcon] = useState(String(d.icon || d.icone || ""));
  const [image, setImage] = useState(String(d.image || d.banner || ""));
  const [ctaLabel, setCtaLabel] = useState(String(d.cta_label || ""));
  const [ctaUrl, setCtaUrl] = useState(String(d.cta_url || ""));
  const [sort, setSort] = useState(section.sort ?? 0);
  const [visible, setVisible] = useState(section.visible);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      await cmsApi.saveSection({
        id: section.id,
        site: section.site,
        key: section.key,
        type: section.type,
        label: label.trim() || section.label,
        visible,
        sort: Number(sort) || 0,
        source: section.source,
        data: {
          ...d,
          title,
          kicker,
          lead,
          icon,
          image,
          cta_label: ctaLabel,
          cta_url: ctaUrl,
        },
      });
      toast("Objeto atualizado");
      onSaved();
      onCancel();
    } catch (e: any) {
      toast(e?.message || String(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-brand-200 bg-brand-50/20 p-4 dark:border-brand-500/30 dark:bg-brand-500/5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold tracking-wide text-brand-700 uppercase dark:text-brand-400">
          Edição rápida · #{section.key}
        </p>
        <Btn size="sm" variant="ghost" onClick={onOpenFullModal}>
          Abrir editor completo (textos, mídia e vídeos) ↗
        </Btn>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <div>
          <Label htmlFor={`inl-lbl-${section.id}`}>Nome interno</Label>
          <input
            id={`inl-lbl-${section.id}`}
            className={inputCls}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor={`inl-kicker-${section.id}`}>Subtítulo / Chamada</Label>
          <input
            id={`inl-kicker-${section.id}`}
            className={inputCls}
            value={kicker}
            onChange={(e) => setKicker(e.target.value)}
            placeholder="Ex.: Destaque"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor={`inl-ico-${section.id}`}>Ícone</Label>
            <input
              id={`inl-ico-${section.id}`}
              className={inputCls}
              value={icon}
              onChange={(e) => setIcon(e.target.value)}
              placeholder="✨"
            />
          </div>
          <div>
            <Label htmlFor={`inl-sort-${section.id}`}>Ordem</Label>
            <input
              id={`inl-sort-${section.id}`}
              type="number"
              className={inputCls}
              value={sort}
              onChange={(e) => setSort(Number(e.target.value) || 0)}
            />
          </div>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <Label htmlFor={`inl-title-${section.id}`}>Título exibido</Label>
          <input
            id={`inl-title-${section.id}`}
            className={inputCls}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Título principal da seção"
          />
        </div>
        <div>
          <Label htmlFor={`inl-lead-${section.id}`}>Texto / Descrição</Label>
          <input
            id={`inl-lead-${section.id}`}
            className={inputCls}
            value={lead}
            onChange={(e) => setLead(e.target.value)}
            placeholder="Texto de apoio exibido abaixo do título"
          />
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <Label htmlFor={`inl-ctal-${section.id}`}>Texto do botão (CTA)</Label>
          <input
            id={`inl-ctal-${section.id}`}
            className={inputCls}
            value={ctaLabel}
            onChange={(e) => setCtaLabel(e.target.value)}
            placeholder="Ex.: Falar com o comercial"
          />
        </div>
        <div>
          <Label htmlFor={`inl-ctau-${section.id}`}>Link do botão (CTA)</Label>
          <input
            id={`inl-ctau-${section.id}`}
            className={inputCls}
            value={ctaUrl}
            onChange={(e) => setCtaUrl(e.target.value)}
            placeholder="https://… ou #contato"
          />
        </div>
      </div>

      <div>
        <Label>Imagem / Banner da seção</Label>
        <ImageInput value={image} onChange={setImage} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <Toggle
          checked={visible}
          onChange={setVisible}
          label={visible ? "Visível na página" : "Oculta na página"}
        />
        <div className="flex gap-2">
          <Btn size="sm" variant="outline" onClick={onCancel} disabled={busy}>
            Cancelar
          </Btn>
          <Btn size="sm" onClick={save} disabled={busy}>
            {busy ? "Salvando…" : "Salvar alterações"}
          </Btn>
        </div>
      </div>
    </div>
  );
}

export default function PageObjectBuilder({
  open,
  onClose,
  site,
  sections,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  site: Site;
  sections: Section[];
  onCreated: () => void;
}) {
  const [step, setStep] = useState<"catalog" | "configure">("catalog");
  const [selected, setSelected] = useState<PageObjectCatalogItem | null>(null);
  const [label, setLabel] = useState("");
  const [key, setKey] = useState("");
  const [kicker, setKicker] = useState("");
  const [title, setTitle] = useState("");
  const [lead, setLead] = useState("");
  const [icon, setIcon] = useState("");
  const [image, setImage] = useState("");
  const [ctaLabel, setCtaLabel] = useState("");
  const [ctaUrl, setCtaUrl] = useState("");
  const [placement, setPlacement] = useState<PlacementOption>("after_hero");
  const [afterSection, setAfterSection] = useState<string>("");
  const [customSort, setCustomSort] = useState<number>(100);
  const [visible, setVisible] = useState(true);
  const [busy, setBusy] = useState(false);

  const presentKinds = useMemo(() => {
    const map = new Map<PageObjectKind, number>();
    for (const s of sections) {
      const m = matchCatalogItemForSection(s);
      if (m) map.set(m.kind, (map.get(m.kind) ?? 0) + 1);
    }
    return map;
  }, [sections]);

  const missingCount = PAGE_OBJECT_CATALOG.filter((c) => !presentKinds.has(c.kind)).length;

  const resetAndClose = () => {
    setStep("catalog");
    setSelected(null);
    onClose();
  };

  const pickCatalogItem = (item: PageObjectCatalogItem) => {
    setSelected(item);
    setLabel(item.label);
    setKey(item.defaultKey);
    setKicker(item.defaults.kicker || "");
    setTitle(item.defaults.title);
    setLead(item.defaults.lead);
    setIcon(item.defaults.icon);
    setImage("");
    setCtaLabel(item.defaults.cta_label || "");
    setCtaUrl(item.defaults.cta_url || "");
    setPlacement(item.kind === "hero" ? "top" : sections.length > 0 ? "after_hero" : "top");
    setAfterSection(sections[0]?.key || "");
    setCustomSort((sections.at(-1)?.sort ?? 0) + 10);
    setVisible(true);
    setStep("configure");
  };

  const handleSave = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const safeKey = slugify(key || label || selected.defaultKey) || selected.defaultKey;
      const extraMeta = {
        is_custom_object: true,
        object_type: selected.kind,
        placement,
        after_section: placement === "after_section" ? afterSection : undefined,
      };
      const payload = {
        site: site.slug,
        key: safeKey,
        type: selected.sectionType,
        label: label.trim() || selected.label,
        visible,
        sort: placement === "custom" ? Number(customSort) || 0 : (sections.at(-1)?.sort ?? 0) + 10,
        source:
          selected.sectionType === "collection" && selected.collectionKey
            ? { collection: selected.collectionKey, limit: 12 }
            : null,
        data: {
          kicker: kicker.trim(),
          title: title.trim(),
          lead: lead.trim(),
          icon: icon.trim() || selected.icon,
          image: image.trim(),
          cta_label: ctaLabel.trim(),
          cta_url: ctaUrl.trim(),
          ...extraMeta,
          extra: extraMeta,
        },
        placement,
        after_section: placement === "after_section" ? afterSection : undefined,
      };

      await cmsApi.saveSection(payload as Partial<Section>);
      toast(`Objeto "${label.trim() || selected.label}" adicionado à página!`);
      onCreated();
      resetAndClose();
    } catch (e: any) {
      toast(e?.message || String(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={resetAndClose}
      wide
      title={
        step === "catalog" ? (
          <>
            ＋ Adicionar objeto na página{" "}
            <span className="text-sm font-normal text-gray-500">· {site.name}</span>
          </>
        ) : (
          <>
            {selected?.icon} Configurar objeto ·{" "}
            <span className="text-gray-500">{selected?.label}</span>
          </>
        )
      }
      footer={
        step === "configure" ? (
          <>
            <Btn variant="ghost" onClick={() => setStep("catalog")} disabled={busy}>
              ← Voltar ao catálogo
            </Btn>
            <Btn variant="outline" onClick={resetAndClose} disabled={busy}>
              Cancelar
            </Btn>
            <Btn onClick={handleSave} disabled={busy}>
              {busy ? "Adicionando…" : "Adicionar à página"}
            </Btn>
          </>
        ) : (
          <Btn variant="outline" onClick={resetAndClose}>
            Fechar
          </Btn>
        )
      }
    >
      {step === "catalog" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-gray-50 px-4 py-3 text-sm dark:bg-white/[0.03]">
            <p className="text-gray-600 dark:text-gray-300">
              Escolha um objeto do catálogo abaixo e defina a posição exata onde ele aparecerá na Landing Page.
            </p>
            {missingCount > 0 && (
              <Badge color="brand">{missingCount} objeto(s) ainda não estão na página</Badge>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {PAGE_OBJECT_CATALOG.map((item) => {
              const count = presentKinds.get(item.kind) ?? 0;
              const isMissing = count === 0;
              return (
                <button
                  key={item.kind}
                  type="button"
                  onClick={() => pickCatalogItem(item)}
                  className={cn(
                    "flex cursor-pointer flex-col items-start rounded-2xl border p-4 text-start transition hover:border-brand-500 hover:bg-brand-50/40 dark:hover:bg-brand-500/10",
                    isMissing
                      ? "border-brand-200 bg-brand-50/20 dark:border-brand-500/30 dark:bg-brand-500/5"
                      : "border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.02]",
                  )}
                >
                  <div className="mb-2 flex w-full items-center justify-between gap-2">
                    <span className="text-2xl" aria-hidden>
                      {item.icon}
                    </span>
                    {isMissing ? (
                      <Badge color="brand">Disponível · Novo</Badge>
                    ) : (
                      <Badge color="gray">Na página ({count})</Badge>
                    )}
                  </div>
                  <b className="text-sm text-gray-800 dark:text-white/90">{item.label}</b>
                  <span className="mt-1 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
                    {item.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Seletor de posição exata na página */}
          <div className="rounded-xl border border-brand-200 bg-brand-50/30 p-4 dark:border-brand-500/30 dark:bg-brand-500/5">
            <p className="mb-3 text-sm font-semibold text-gray-800 dark:text-white/90">
              📍 Onde este objeto deve aparecer na página?
            </p>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <Label htmlFor="obj-placement">Localização na Landing Page</Label>
                <select
                  id="obj-placement"
                  className={inputCls}
                  value={placement}
                  onChange={(e) => setPlacement(e.target.value as PlacementOption)}
                >
                  <option value="top">No topo da página</option>
                  <option value="after_hero">Logo após o Hero</option>
                  {sections.length > 0 && (
                    <option value="after_section">Após uma seção específica…</option>
                  )}
                  <option value="before_footer">Antes do rodapé</option>
                  <option value="custom">Ordem personalizada (número)</option>
                </select>
              </div>

              {placement === "after_section" && sections.length > 0 && (
                <div>
                  <Label htmlFor="obj-after-sec">Inserir logo após a seção</Label>
                  <select
                    id="obj-after-sec"
                    className={inputCls}
                    value={afterSection}
                    onChange={(e) => setAfterSection(e.target.value)}
                  >
                    {sections.map((s, idx) => (
                      <option key={s.id} value={s.key}>
                        {idx + 1}. {s.label} (#{s.key})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {placement === "custom" && (
                <div>
                  <Label htmlFor="obj-custom-sort" hint="menor aparece primeiro">
                    Ordem numérica
                  </Label>
                  <input
                    id="obj-custom-sort"
                    type="number"
                    className={inputCls}
                    value={customSort}
                    onChange={(e) => setCustomSort(Number(e.target.value) || 0)}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Campos do objeto */}
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <Label htmlFor="obj-label">Nome interno da seção</Label>
              <input
                id="obj-label"
                className={inputCls}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="obj-key" hint="âncora #id">
                Identificador
              </Label>
              <input
                id="obj-key"
                className={inputCls}
                value={key}
                onChange={(e) => setKey(slugify(e.target.value))}
              />
            </div>
            <div>
              <Label htmlFor="obj-icon">Ícone</Label>
              <input
                id="obj-icon"
                className={inputCls}
                value={icon}
                onChange={(e) => setIcon(e.target.value)}
                placeholder="✨"
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <Label htmlFor="obj-kicker">Subtítulo / Chamada acima</Label>
              <input
                id="obj-kicker"
                className={inputCls}
                value={kicker}
                onChange={(e) => setKicker(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="obj-title">Título exibido na página</Label>
              <input
                id="obj-title"
                className={inputCls}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
          </div>

          <div>
            <Label htmlFor="obj-lead">Texto de apoio / Descrição</Label>
            <textarea
              id="obj-lead"
              rows={3}
              className={cn(inputCls, "h-auto py-2")}
              value={lead}
              onChange={(e) => setLead(e.target.value)}
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <Label htmlFor="obj-ctal">Texto do botão (CTA)</Label>
              <input
                id="obj-ctal"
                className={inputCls}
                value={ctaLabel}
                onChange={(e) => setCtaLabel(e.target.value)}
                placeholder="Opcional"
              />
            </div>
            <div>
              <Label htmlFor="obj-ctau">Link do botão (CTA)</Label>
              <input
                id="obj-ctau"
                className={inputCls}
                value={ctaUrl}
                onChange={(e) => setCtaUrl(e.target.value)}
                placeholder="https://… ou #contato"
              />
            </div>
          </div>

          <div>
            <Label>Imagem / Banner (opcional)</Label>
            <ImageInput value={image} onChange={setImage} />
          </div>

          <Toggle
            checked={visible}
            onChange={setVisible}
            label={visible ? "Publicar visível imediatamente na página" : "Criar oculta (rascunho)"}
          />
        </div>
      )}
    </Modal>
  );
}
