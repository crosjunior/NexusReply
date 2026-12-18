"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { cmsApi } from "@/lib/cms-v2/api-client";
import { COMPONENTS, componentOf, isTemplate, TEMPLATES, type TemplateKey } from "@/lib/cms-v2/layouts";
import { reloadMeta, setCurrent, siteModules, toast, useCmsHref, useMeta } from "@/lib/cms-v2/store";
import {
  SECTION_TYPES,
  slugify,
  type FieldDef,
  type Item,
  type Section,
  type SectionType,
  type Site,
} from "@/lib/cms-v2/types";
import { useConfirm } from "@/context/ConfirmContext";
import { FieldGrid } from "@/components/cms-v2/fields";
import PageObjectBuilder, {
  InlineSectionEditor,
  matchCatalogItemForSection,
  PageObjectQuickLinks,
} from "@/components/cms-v2/PageObjectBuilder";
import SectionTexts from "@/components/cms-v2/SectionTexts";
import {
  Badge,
  Btn,
  Card,
  cn,
  Empty,
  inputCls,
  Label,
  Modal,
  PageHeader,
  Spinner,
  Toggle,
} from "@/components/cms-v2/ui";

const F = (
  key: string,
  label: string,
  type: FieldDef["type"] = "text",
  extra: Partial<FieldDef> = {},
): FieldDef => ({ key, label, type, ...extra });

const BASE: FieldDef[] = [
  F("kicker", "Chamada acima do título", "text", { width: "half" }),
  F("icon", "Ícone da seção", "text", { width: "half", help: "Emoji ou ícone exibido no cabeçalho da seção." }),
  F("title", "Título", "text", {
    help: "Use *asteriscos* para destacar parte do título (cor de destaque da página).",
  }),
  F("lead", "Texto de apoio", "textarea"),
];
const CTA: FieldDef[] = [
  F("cta_label", "Texto do botão", "text", { width: "half" }),
  F("cta_url", "Link do botão", "url", { width: "half" }),
];
const LOOK: FieldDef[] = [
  F("bg", "Cor de fundo", "color", { width: "half" }),
  F("color", "Cor do texto", "color", { width: "half" }),
];
const CARD_FIELDS: FieldDef[] = [
  F("image", "Imagem", "image"),
  F("tag", "Etiqueta", "text", { width: "half" }),
  F("title", "Título", "text", { width: "half" }),
  F("text", "Texto", "textarea"),
  F("link", "Link", "url", { width: "half" }),
  F("link_label", "Texto do link", "text", { width: "half" }),
];

const FIELDS: Record<SectionType, FieldDef[]> = {
  native: [
    ...BASE,
    F("image", "Imagem principal", "image", {
      help: "Aplicada quando o layout marca uma imagem editável.",
    }),
    ...CTA,
  ],
  text_image: [
    ...BASE,
    F("body", "Texto", "richtext", {
      help: "Aceita **negrito**, [link](https://…) e parágrafos separados por linha em branco.",
    }),
    F("image", "Imagem", "image"),
    F("image_side", "Posição da imagem", "select", {
      options: ["right", "left"],
      labels: { right: "Direita", left: "Esquerda" },
      width: "half",
    }),
    ...CTA,
    ...LOOK,
  ],
  cards: [...BASE, F("items", "Cards", "repeater", { fields: CARD_FIELDS }), ...CTA, ...LOOK],
  banner: [...BASE, F("image", "Imagem de fundo", "image"), ...CTA],
  gallery: [
    ...BASE,
    F("items", "Fotos", "repeater", { fields: [F("image", "Imagem", "image"), F("title", "Legenda")] }),
    ...LOOK,
  ],
  html: [...BASE, F("body", "Texto", "richtext"), ...CTA, ...LOOK],
  collection: [...BASE, ...CTA, ...LOOK],
};

function SectionModal({
  s,
  onClose,
  onSaved,
  cats,
  site,
}: {
  s: Section | null;
  onClose: () => void;
  onSaved: () => void;
  cats: Item[];
  site: Site;
}) {
  const { collections } = useMeta();
  const [d, setD] = useState<Section | null>(s);
  const [pane, setPane] = useState<"campos" | "textos">("campos");
  useEffect(() => {
    setD(s);
    setPane("campos");
  }, [s]);
  if (!d) return null;

  const tpl = isTemplate(site.layout);
  const comp = tpl && d.type === "native" ? componentOf(d.key) : undefined;
  const fields = comp ? comp.fields : FIELDS[d.type];
  const fixed = !tpl && d.type === "native";

  const save = async () => {
    try {
      await cmsApi.saveSection({ ...d, key: d.key || "secao-" + slugify(d.label) });
      toast("Seção salva");
      onSaved();
      onClose();
    } catch (e: any) {
      toast(e?.message || String(e), "error");
    }
  };

  return (
    <Modal
      open={!!s}
      onClose={onClose}
      wide
      title={
        <>
          {SECTION_TYPES[d.type].icon} {d.id ? "Editar seção" : "Nova seção"} ·{" "}
          <span className="text-gray-500">{SECTION_TYPES[d.type].label}</span>
        </>
      }
      footer={
        <>
          <Btn variant="outline" onClick={onClose}>
            Cancelar
          </Btn>
          <Btn onClick={save}>Salvar seção</Btn>
        </>
      }
    >
      <div className="mb-5 grid gap-4 md:grid-cols-2">
        <div>
          <Label htmlFor="sl">Nome interno</Label>
          <input
            id="sl"
            className={inputCls}
            value={d.label}
            onChange={(e) => setD({ ...d, label: e.target.value })}
          />
        </div>
        <div>
          <Label htmlFor="sk" hint="âncora no menu">
            Identificador
          </Label>
          <input
            id="sk"
            className={inputCls}
            value={d.key}
            disabled={d.type === "native"}
            placeholder="gerado a partir do nome"
            onChange={(e) => setD({ ...d, key: slugify(e.target.value) })}
          />
        </div>
        <div className="md:col-span-2">
          <Toggle
            checked={d.visible}
            onChange={(v) => setD({ ...d, visible: v })}
            label={d.visible ? "Visível na página" : "Oculta na página"}
          />
        </div>
      </div>

      {d.type === "collection" && (
        <div className="mb-5 grid gap-4 rounded-xl bg-gray-50 p-4 md:grid-cols-2 dark:bg-white/[0.03]">
          <div>
            <Label htmlFor="sc">Coleção</Label>
            <select
              id="sc"
              className={inputCls}
              value={d.source?.collection || ""}
              onChange={(e) => setD({ ...d, source: { ...d.source, collection: e.target.value } })}
            >
              <option value="">Selecione…</option>
              {collections.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="sca">Categoria (opcional)</Label>
            <select
              id="sca"
              className={inputCls}
              value={d.source?.category || ""}
              onChange={(e) =>
                setD({ ...d, source: { ...d.source, category: e.target.value || undefined } })
              }
            >
              <option value="">Todas</option>
              {cats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="slim">Quantidade máxima</Label>
            <input
              id="slim"
              type="number"
              min={1}
              className={inputCls}
              value={d.source?.limit ?? 12}
              onChange={(e) => setD({ ...d, source: { ...d.source, limit: Number(e.target.value) } })}
            />
          </div>
          <div className="pt-7">
            <Toggle
              checked={!!d.source?.featured}
              onChange={(v) => setD({ ...d, source: { ...d.source, featured: v } })}
              label="Só itens em destaque"
            />
          </div>
        </div>
      )}

      {fixed && (
        <div className="mb-4 flex gap-2">
          <Btn size="sm" variant={pane === "campos" ? "primary" : "outline"} onClick={() => setPane("campos")}>
            Título e chamada
          </Btn>
          <Btn size="sm" variant={pane === "textos" ? "primary" : "outline"} onClick={() => setPane("textos")}>
            Textos, imagens e vídeos da seção
          </Btn>
        </div>
      )}

      {pane === "textos" && fixed ? (
        <SectionTexts
          site={site}
          sectionKey={d.key}
          data={d.data}
          onChange={(k, v) => setD({ ...d, data: { ...d.data, [k]: v } })}
        />
      ) : (
        <FieldGrid
          fields={fields}
          data={d.data}
          onChange={(k, v) => setD({ ...d, data: { ...d.data, [k]: v } })}
        />
      )}
    </Modal>
  );
}

function SectionsTab({ site }: { site: Site }) {
  const askConfirm = useConfirm();
  const cmsHref = useCmsHref();
  const [list, setList] = useState<Section[] | null>(null);
  const [edit, setEdit] = useState<Section | null>(null);
  const [inlineId, setInlineId] = useState<string | null>(null);
  const [objectBuilderOpen, setObjectBuilderOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const [cats, setCats] = useState<Item[]>([]);
  const { collections } = useMeta();
  const mods = siteModules(site, collections);
  const tpl = isTemplate(site.layout);

  const load = () =>
    cmsApi
      .sections(site.slug)
      .then(setList)
      .catch((e) => toast(e instanceof Error ? e.message : String(e), "error"));

  useEffect(() => {
    setList(null);
    load();
    cmsApi.items("categorias").then(setCats).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site.slug]);

  if (!list) return <Spinner />;

  const persist = async (n: Section[]) => {
    const rows = n.map((s, i) => ({ ...s, sort: i * 10 }));
    setList(rows);
    try {
      await cmsApi.reorderSections(
        rows.map((r) => ({ id: r.id, sort: r.sort })),
        site.slug,
      );
      toast("Ordem salva");
    } catch (e: any) {
      toast(e?.message || String(e), "error");
    }
  };

  const move = (i: number, j: number) => {
    if (j < 0 || j >= list.length) return;
    const n = [...list];
    const [x] = n.splice(i, 1);
    n.splice(j, 0, x);
    persist(n);
  };

  const toggle = async (s: Section) => {
    setList(list.map((x) => (x.id === s.id ? { ...x, visible: !x.visible } : x)));
    try {
      await cmsApi.saveSection({
        id: s.id,
        site: s.site,
        key: s.key,
        label: s.label,
        type: s.type,
        visible: !s.visible,
      });
    } catch (e: any) {
      toast(e?.message || String(e), "error");
      load();
    }
  };

  const del = async (s: Section) => {
    const ok = await askConfirm({
      title: "Excluir seção",
      description: `Excluir a seção "${s.label}"? Esta ação não pode ser desfeita.`,
      confirmLabel: "Excluir",
      danger: true,
    });
    if (!ok) return;
    try {
      await cmsApi.deleteSection(s.id);
      toast("Seção excluída");
      load();
    } catch (e: any) {
      toast(e?.message || String(e), "error");
    }
  };

  const addComponent = (k: string) => {
    setAdding(false);
    const used = list.filter((x) => x.key === k || x.key.startsWith(k + "-")).length;
    const c = COMPONENTS[k];
    setEdit({
      id: undefined as unknown as string,
      site: site.slug,
      key: used ? `${k}-${used + 1}` : k,
      type: "native",
      label: c.label,
      visible: true,
      sort: (list.at(-1)?.sort ?? 0) + 10,
      data: JSON.parse(JSON.stringify(c.defaults).replace(/\{nome\}/g, site.name)),
      source: null,
    });
  };

  const create = (type: SectionType) => {
    setAdding(false);
    setEdit({
      id: undefined as unknown as string,
      site: site.slug,
      key: "",
      type,
      label: SECTION_TYPES[type].label,
      visible: true,
      sort: (list.at(-1)?.sort ?? 0) + 10,
      data: {},
      source: type === "collection" ? { limit: 12 } : null,
    });
  };

  return (
    <Card
      title="Seções e objetos da página"
      actions={
        <>
          <Btn size="sm" variant="outline" onClick={() => setAdding(true)}>
            ＋ Seção livre
          </Btn>
          <Btn size="sm" onClick={() => setObjectBuilderOpen(true)}>
            ＋ Adicionar objeto na página
          </Btn>
        </>
      }
    >
      <p className="mb-4 text-sm text-gray-500 dark:text-gray-400">
        Arraste para reordenar, use <b>Edição rápida</b> para alterar títulos, textos, ícones, imagens e CTAs na hora, ou clique em <b>＋ Adicionar objeto na página</b> para inserir novos blocos escolhendo a posição exata na Landing Page.
      </p>

      <PageObjectQuickLinks site={site} />

      {list.length === 0 ? (
        <Empty>Nenhuma seção cadastrada. Clique em &quot;＋ Adicionar objeto na página&quot; para começar.</Empty>
      ) : (
        <ol className="space-y-2">
          {list.map((s, i) => {
            const matchedCatalog = matchCatalogItemForSection(s);
            const linkedCol = s.source?.collection || matchedCatalog?.collectionKey;
            const hasLinkedCol = linkedCol && collections.some((c) => c.key === linkedCol);
            const isInline = inlineId === s.id;
            return (
              <li
                key={s.id}
                draggable={!isInline}
                onDragStart={() => setDrag(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (drag !== null && drag !== i) move(drag, i);
                  setDrag(null);
                }}
                className={cn(
                  "rounded-xl border px-3 py-3 transition",
                  s.visible
                    ? "border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03]"
                    : "border-dashed border-gray-300 bg-gray-50 opacity-70 dark:border-gray-700 dark:bg-transparent",
                  drag === i && "ring-2 ring-brand-500",
                )}
              >
                <div className="flex flex-wrap items-center gap-3">
                  <span className="cursor-grab px-1 text-gray-400" aria-hidden>
                    ⋮⋮
                  </span>
                  <span className="w-6 text-center text-lg" aria-hidden>
                    {s.data?.icon || matchedCatalog?.icon || SECTION_TYPES[s.type].icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-medium text-gray-800 dark:text-white/90">{s.label}</p>
                      <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-gray-500 dark:bg-white/10 dark:text-gray-400">
                        #{i + 1} · ordem {s.sort}
                      </span>
                      {s.data?.is_custom_object && <Badge color="brand">Objeto adicionado</Badge>}
                    </div>
                    <p className="truncate text-xs text-gray-500">
                      #{s.key} · {SECTION_TYPES[s.type].label}
                      {s.data?.title ? ` · "${String(s.data.title)}"` : ""}
                    </p>
                  </div>
                  {hasLinkedCol && (
                    <Link
                      href={cmsHref(`/c/${linkedCol}?site=${encodeURIComponent(site.slug)}`)}
                      className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-brand-600 transition hover:border-brand-400 hover:bg-brand-50/40 dark:border-gray-700 dark:text-brand-400"
                    >
                      Gerenciar itens →
                    </Link>
                  )}
                  <Toggle
                    checked={s.visible}
                    onChange={() => toggle(s)}
                    label={<span className="hidden sm:inline">{s.visible ? "Visível" : "Oculta"}</span>}
                  />
                  <div className="flex flex-wrap gap-1">
                    <Btn size="sm" variant="ghost" onClick={() => move(i, i - 1)} title="Subir">
                      ↑
                    </Btn>
                    <Btn size="sm" variant="ghost" onClick={() => move(i, i + 1)} title="Descer">
                      ↓
                    </Btn>
                    <Btn
                      size="sm"
                      variant={isInline ? "primary" : "outline"}
                      onClick={() => setInlineId(isInline ? null : s.id)}
                    >
                      {isInline ? "Fechar" : "Edição rápida"}
                    </Btn>
                    <Btn size="sm" variant="outline" onClick={() => setEdit(s)}>
                      Editar
                    </Btn>
                    {(s.type !== "native" || tpl) && (
                      <Btn size="sm" variant="ghost" onClick={() => del(s)} title="Excluir">
                        🗑
                      </Btn>
                    )}
                  </div>
                </div>

                {isInline && (
                  <InlineSectionEditor
                    section={s}
                    onSaved={load}
                    onCancel={() => setInlineId(null)}
                    onOpenFullModal={() => {
                      setInlineId(null);
                      setEdit(s);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ol>
      )}

      <PageObjectBuilder
        open={objectBuilderOpen}
        onClose={() => setObjectBuilderOpen(false)}
        site={site}
        sections={list}
        onCreated={load}
      />

      <Modal open={adding} onClose={() => setAdding(false)} title="Que tipo de seção você quer criar?" wide>
        {tpl && (
          <>
            <p className="mb-3 text-sm font-medium text-gray-700 dark:text-gray-300">
              Componentes do layout
            </p>
            <div className="mb-6 grid gap-3 sm:grid-cols-3">
              {Object.entries(COMPONENTS)
                .filter(([, c]) => !c.module || mods.includes(c.module))
                .map(([k, c]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => addComponent(k)}
                    className="cursor-pointer rounded-xl border border-gray-200 p-3 text-start text-sm transition hover:border-brand-500 dark:border-gray-800"
                  >
                    <span aria-hidden>{c.icon}</span>{" "}
                    <b className="text-gray-800 dark:text-white/90">{c.label}</b>
                  </button>
                ))}
            </div>
            <p className="mb-3 text-sm font-medium text-gray-700 dark:text-gray-300">Seções livres</p>
          </>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {(Object.keys(SECTION_TYPES) as SectionType[])
            .filter((t) => t !== "native")
            .map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => create(t)}
                className="cursor-pointer rounded-2xl border border-gray-200 p-4 text-start transition hover:border-brand-500 hover:bg-brand-50/40 dark:border-gray-800 dark:hover:bg-brand-500/10"
              >
                <span className="text-2xl" aria-hidden>
                  {SECTION_TYPES[t].icon}
                </span>
                <b className="mt-2 block text-gray-800 dark:text-white/90">{SECTION_TYPES[t].label}</b>
                <span className="text-sm text-gray-500">{SECTION_TYPES[t].desc}</span>
              </button>
            ))}
        </div>
      </Modal>

      <SectionModal s={edit} onClose={() => setEdit(null)} onSaved={load} cats={cats} site={site} />
    </Card>
  );
}

const SETTINGS: FieldDef[] = [
  F("aviso", "Aviso no topo da página", "text", {
    help: "Faixa flutuante de aviso. Ex.: Horário especial de Natal até 23h.",
  }),
  F("aviso_link", "Link do aviso", "url", { width: "half" }),
  F("aviso_ativo", "Mostrar aviso", "boolean", { width: "half" }),
  F("seo_title", "Título para buscadores e abas", "text"),
  F("seo_description", "Descrição para buscadores", "textarea"),
  F("telefone", "Telefone", "text", { width: "half" }),
  F("whatsapp", "WhatsApp", "text", { width: "half" }),
  F("imprensa_telefone", "Assessoria de imprensa", "text", { width: "half" }),
  F("email", "E-mail", "text", { width: "half" }),
  F("instagram", "Instagram", "url", { width: "half" }),
  F("youtube", "YouTube", "url", { width: "half" }),
  F("trabalhe_conosco", "Link Trabalhe Conosco", "url", { width: "half" }),
  F("endereco", "Endereço", "text"),
  F("horarios", "Horários", "textarea"),
  F("cor_primaria", "Cor principal", "color", { width: "half" }),
  F("cor_destaque", "Cor de destaque", "color", { width: "half" }),
];

function SettingsTab({ site }: { site: Site }) {
  const askConfirm = useConfirm();
  const { collections, isOwner } = useMeta();
  const router = useRouter();
  const cmsHref = useCmsHref();
  const [s, setS] = useState<Site & { seo_indexavel?: boolean }>(site as Site & { seo_indexavel?: boolean });
  const seoIndexavel =
    typeof s.settings?.seo_indexavel === "boolean"
      ? s.settings.seo_indexavel
      : Boolean(s.seo_indexavel ?? false);
  const tpl = isTemplate(s.layout);
  const mods = siteModules(s, collections);
  const flip = (k: string) =>
    setS({ ...s, modules: mods.includes(k) ? mods.filter((m) => m !== k) : [...mods, k] });
  const setSeoIndexavel = (v: boolean) =>
    setS({
      ...s,
      seo_indexavel: v,
      settings: { ...s.settings, seo_indexavel: v },
    });

  const remove = async () => {
    const ok = await askConfirm({
      title: "Excluir landing page",
      description: `Excluir a landing page "${site.name}" e as seções dela? Os itens das coleções continuam cadastrados.`,
      confirmLabel: "Excluir",
      danger: true,
    });
    if (!ok) return;
    try {
      await cmsApi.deleteSite(site.slug);
      toast("Página excluída");
      setCurrent("");
      await reloadMeta();
      router.push(cmsHref("/"));
    } catch (e: any) {
      toast(e?.message || String(e), "error");
    }
  };

  useEffect(() => setS(site), [site]);

  const save = async () => {
    try {
      await cmsApi.saveSite({
        ...s,
        settings: { ...s.settings, seo_indexavel: seoIndexavel },
      } as Partial<Site> & { slug: string; seo_indexavel?: boolean });
      toast("Configurações salvas");
      reloadMeta();
    } catch (e: any) {
      toast(e?.message || String(e), "error");
    }
  };

  return (
    <Card
      title="Configurações da página"
      actions={
        <Btn size="sm" onClick={save}>
          Salvar
        </Btn>
      }
    >
      <div className="mb-5 grid gap-4 md:grid-cols-2">
        <div>
          <Label htmlFor="sn">Nome</Label>
          <input
            id="sn"
            className={inputCls}
            value={s.name}
            onChange={(e) => setS({ ...s, name: e.target.value })}
          />
        </div>
        <div>
          <Label htmlFor="su">Endereço publicado</Label>
          <input
            id="su"
            className={inputCls}
            value={s.url ?? ""}
            onChange={(e) => setS({ ...s, url: e.target.value })}
          />
        </div>
        <div>
          <Label htmlFor="sly" hint="define o visual; os dados são compartilhados">
            Layout
          </Label>
          {tpl ? (
            <select
              id="sly"
              className={inputCls}
              value={s.layout}
              onChange={(e) => setS({ ...s, layout: e.target.value })}
            >
              {(Object.keys(TEMPLATES) as TemplateKey[]).map((k) => (
                <option key={k} value={k}>
                  {TEMPLATES[k].name}
                </option>
              ))}
            </select>
          ) : (
            <input id="sly" className={inputCls} value={`Exclusivo · ${s.layout}`} disabled />
          )}
        </div>
        <div className="pt-7">
          <Toggle
            checked={s.published}
            onChange={(v) => setS({ ...s, published: v })}
            label={
              s.published ? "Página ligada ao CMS" : "CMS desligado (página usa o conteúdo estático)"
            }
          />
        </div>
        <div className="md:col-span-2 rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-white/[0.03]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-gray-800 dark:text-white/90">
                Indexação nos buscadores (SEO · meta robots)
              </p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                {seoIndexavel
                  ? "Produção: envia meta robots = \"index, follow\" permitindo indexação no Google e demais buscadores."
                  : "Apresentação / Homologação: envia meta robots = \"noindex, nofollow\" bloqueando indexação."}
              </p>
            </div>
            <Toggle
              checked={seoIndexavel}
              onChange={setSeoIndexavel}
              label={
                seoIndexavel ? "index, follow (produção)" : "noindex, nofollow (apresentação)"
              }
            />
          </div>
        </div>
      </div>

      <div className="mb-6 rounded-xl bg-gray-50 p-4 dark:bg-white/[0.03]">
        <p className="mb-1 text-sm font-medium text-gray-800 dark:text-white/90">
          Conteúdos que esta página usa
        </p>
        <p className="mb-3 text-xs text-gray-500">
          O painel só mostra estas coleções quando esta página estiver selecionada
          {tpl ? " e os componentes do layout dependem delas" : ""}.
        </p>
        <div className="flex flex-wrap gap-2">
          {collections.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => flip(c.key)}
              aria-pressed={mods.includes(c.key)}
              className={cn(
                "cursor-pointer rounded-full border px-3 py-1.5 text-sm transition",
                mods.includes(c.key)
                  ? "border-brand-500 bg-brand-500 text-white"
                  : "border-gray-300 text-gray-600 dark:border-gray-700 dark:text-gray-400",
              )}
            >
              {c.icon} {c.name}
            </button>
          ))}
        </div>
      </div>

      <FieldGrid
        fields={tpl ? [F("logo", "Logo (fundo escuro)", "image"), ...SETTINGS] : SETTINGS}
        data={s.settings}
        onChange={(k, v) => setS({ ...s, settings: { ...s.settings, [k]: v } })}
      />

      {tpl && isOwner && (
        <div className="mt-6 border-t border-gray-100 pt-4 dark:border-gray-800">
          <Btn variant="ghost" onClick={remove}>
            🗑 Excluir esta landing page
          </Btn>
        </div>
      )}
    </Card>
  );
}

function LinkedTab({ site }: { site: Site }) {
  const cmsHref = useCmsHref();
  const { collections: all } = useMeta();
  const mods = siteModules(site, all);
  const collections = all.filter((c) => mods.includes(c.key));
  const [rows, setRows] = useState<{ collection: string; status: string; sites: string[] }[] | null>(
    null,
  );
  useEffect(() => {
    cmsApi.counts().then(setRows).catch(() => setRows([]));
  }, []);
  if (!rows) return <Spinner />;

  return (
    <Card
      title="Conteúdo exibido nesta página"
      actions={
        <span className="text-xs text-gray-500">
          Só as coleções que esta página usa · ajuste em Configurações
        </span>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {collections.map((c) => {
          const n = rows.filter((r) => r.collection === c.key && r.sites.includes(site.slug));
          const pubCount = n.filter((r) => r.status === "published").length;
          const draftCount = n.filter((r) => r.status === "draft").length;
          return (
            <Link
              key={c.key}
              href={cmsHref(`/c/${c.key}?site=${site.slug}`)}
              className="flex items-center gap-3 rounded-xl border border-gray-200 p-4 hover:border-brand-300 dark:border-gray-800"
            >
              <span className="text-2xl" aria-hidden>
                {c.icon}
              </span>
              <span className="min-w-0 flex-1">
                <b className="block truncate text-sm text-gray-800 dark:text-white/90">{c.name}</b>
                <span className="text-xs text-gray-500">
                  {pubCount} publicados{draftCount ? ` · ${draftCount} rascunhos` : ""}
                </span>
              </span>
              <span className="text-gray-400" aria-hidden>
                →
              </span>
            </Link>
          );
        })}
      </div>
    </Card>
  );
}

export default function SiteEditorPage() {
  const params = useParams<{ slug: string }>();
  const slug = String(params?.slug ?? "");
  const { sites, loaded } = useMeta();
  const [tab, setTab] = useState<"sec" | "cfg" | "data">("sec");
  const site = sites.find((s) => s.slug === slug);

  if (!loaded) return <Spinner />;
  if (!site) return <Empty>Página não encontrada.</Empty>;

  const siteSeoIndexavel =
    typeof site.settings?.seo_indexavel === "boolean"
      ? site.settings.seo_indexavel
      : Boolean((site as Site & { seo_indexavel?: boolean }).seo_indexavel ?? false);

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Landing pages", to: "/" }, { label: site.name }]}
        title={
          <>
            {site.name}{" "}
            {!site.published && <Badge color="warning">CMS desligado</Badge>}{" "}
            <Badge color={siteSeoIndexavel ? "success" : "warning"}>
              {siteSeoIndexavel ? "SEO: index, follow" : "SEO: noindex (apresentação)"}
            </Badge>
          </>
        }
        desc="Organize as seções, edite os textos e defina o que aparece nesta página. Lojas, eventos e outros itens são compartilhados entre as páginas: aqui você escolhe só o que esta página mostra."
        actions={
          site.url ? (
            <Btn variant="outline" onClick={() => window.open(site.url!, "_blank", "noopener")}>
              Ver página ↗
            </Btn>
          ) : undefined
        }
      />
      <div className="mb-5 flex flex-wrap gap-2">
        {([
          ["sec", "Seções"],
          ["cfg", "Configurações"],
          ["data", "Conteúdo vinculado"],
        ] as const).map(([k, l]) => (
          <Btn key={k} size="sm" variant={tab === k ? "primary" : "outline"} onClick={() => setTab(k)}>
            {l}
          </Btn>
        ))}
      </div>
      {tab === "sec" && <SectionsTab site={site} />}
      {tab === "cfg" && <SettingsTab site={site} />}
      {tab === "data" && <LinkedTab site={site} />}
    </>
  );
}
