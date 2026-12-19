"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cmsApi } from "@/lib/cms-v2/api-client";
import { fromLocalDateTimeInput, toLocalDateTimeInput } from "@/lib/cms-v2/datetime";
import { toast } from "@/lib/cms-v2/store";
import { imgSrc, type FieldDef, type Item, type MediaFile, type Section, type Site } from "@/lib/cms-v2/types";
import { Btn, cn, Empty, inputCls, Label, Modal, Spinner, Toggle } from "./ui";
import {
  compressImageFile,
  DEFAULT_MAX_AD_BYTES,
  fmtBytes,
  ImageCropCompressModal,
  inspectImageAgainstSpec,
  type ImageUploadSpec,
} from "./ImageCropCompressModal";

const EMOJIS =
  "🛍️ 🏬 🎬 🍽️ ☕ 🍦 🎁 🎄 🎉 🎭 🎵 🧸 👶 🐾 🚗 ⚡ 🅿️ ♿ 🍼 🩺 💳 📶 🛒 🏀 🎮 🌈 🚁 🛡️ 🛎️ 🏛️ 🛗 🕐 📍 📞 ✉️ ⭐ ✨ 🔥 💎 🏷️ 📣 📅 💬 🧩 🌿 🏖️ 🎓 💼 🏥".split(
    " ",
  );

export function MediaPicker({
  open,
  onClose,
  onPick,
  accept = "image/*",
  title = "Escolher imagem",
  imageSpec,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (url: string) => void;
  accept?: string;
  title?: string;
  imageSpec?: ImageUploadSpec;
}) {
  const [tab, setTab] = useState<"upload" | "lib" | "url">("upload");
  const [files, setFiles] = useState<MediaFile[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");
  const [pendingCrop, setPendingCrop] = useState<{ file: File; reason: string; spec: ImageUploadSpec } | null>(null);
  const inp = useRef<HTMLInputElement>(null);
  const isImage = accept === "image/*";

  useEffect(() => {
    if (open && tab === "lib" && !files) {
      cmsApi
        .media("uploads")
        .then(setFiles)
        .catch((e) => {
          toast(e instanceof Error ? e.message : String(e), "error");
          setFiles([]);
        });
    }
  }, [open, tab, files]);

  const uploadFinalFile = async (finalFile: File, infoNote?: string) => {
    setBusy(true);
    try {
      const u = await cmsApi.upload(finalFile);
      toast(infoNote || "Arquivo enviado");
      setFiles(null);
      onPick(u);
      onClose();
    } catch (e: any) {
      toast("Falha no envio: " + (e?.message || String(e)), "error");
    } finally {
      setBusy(false);
    }
  };

  const up = async (list: FileList | null) => {
    if (!list?.length) return;
    const rawFile = list[0];
    if (inp.current) inp.current.value = "";

    // Enforce crop & 5MB compression for images when imageSpec is provided OR file > 5MB
    const isRasterImage = isImage && rawFile.type.startsWith("image/") && !rawFile.type.includes("svg") && !rawFile.type.includes("gif");
    const effectiveSpec: ImageUploadSpec | null = imageSpec
      ? imageSpec
      : isRasterImage && rawFile.size > DEFAULT_MAX_AD_BYTES
        ? {
            aspectRatio: null,
            maxWidth: 2000,
            maxHeight: 2000,
            maxBytes: DEFAULT_MAX_AD_BYTES,
            label: "Máx. 2000×2000 px · 5 MB",
          }
        : null;

    if (isRasterImage && effectiveSpec) {
      setBusy(true);
      try {
        const check = await inspectImageAgainstSpec(rawFile, effectiveSpec);
        if (check.needsCrop) {
          setBusy(false);
          setPendingCrop({ file: rawFile, reason: check.reason, spec: effectiveSpec });
          return;
        }
        if (check.needsCompress) {
          const compressed = await compressImageFile(rawFile, effectiveSpec);
          await uploadFinalFile(
            compressed.file,
            `Imagem reduzida automaticamente de ${fmtBytes(rawFile.size)} para ${fmtBytes(compressed.file.size)} e enviada`,
          );
          return;
        }
      } catch (e: any) {
        toast(e?.message || "Erro ao validar imagem", "error");
        setBusy(false);
        return;
      }
      setBusy(false);
    }

    await uploadFinalFile(rawFile);
  };

  return (
    <Modal open={open} onClose={onClose} title={title} wide>
      <div className="mb-5 flex gap-2">
        {([
          ["upload", "Enviar arquivo"],
          ["lib", "Biblioteca"],
          ["url", "Endereço (URL)"],
        ] as const).map(([k, l]) => (
          <Btn key={k} size="sm" variant={tab === k ? "primary" : "outline"} onClick={() => setTab(k)}>
            {l}
          </Btn>
        ))}
      </div>
      {tab === "upload" && (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            up(e.dataTransfer.files);
          }}
          className="flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-gray-300 px-6 py-14 text-center dark:border-gray-700"
        >
          <div className="text-4xl" aria-hidden>
            {isImage ? "🖼️" : "🎬"}
          </div>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            {isImage ? "Arraste uma imagem para cá ou" : "Arraste um arquivo (vídeo, áudio ou PDF) para cá ou"}
          </p>
          <input ref={inp} type="file" accept={accept} className="hidden" onChange={(e) => up(e.target.files)} />
          <Btn onClick={() => inp.current?.click()} disabled={busy}>
            {busy ? "Enviando…" : "Selecionar do computador"}
          </Btn>
          <p className="text-xs text-gray-400">
            {isImage
              ? imageSpec
                ? `${imageSpec.label ? imageSpec.label + " · " : ""}Máx. ${imageSpec.maxWidth}×${imageSpec.maxHeight} px e ${fmtBytes(imageSpec.maxBytes ?? DEFAULT_MAX_AD_BYTES)}. Imagens maiores abrem a ferramenta de corte ou são reduzidas automaticamente.`
                : "JPG, PNG ou WebP (até 5 MB). Imagens acima de 5 MB são comprimidas automaticamente."
              : "MP4, WebM, MP3 ou PDF (até 50 MB). Você também pode colar uma URL externa ou do YouTube."}
          </p>
        </div>
      )}
      {tab === "lib" &&
        (!files ? (
          <Spinner />
        ) : files.length === 0 ? (
          <Empty icon="🗂️">Nenhuma imagem enviada ainda.</Empty>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {files.map((f) => (
              <button
                key={f.name}
                type="button"
                onClick={() => {
                  onPick(f.url);
                  onClose();
                }}
                className="group cursor-pointer overflow-hidden rounded-xl border border-gray-200 text-start hover:border-brand-500 dark:border-gray-800"
              >
                <img
                  src={f.url}
                  alt=""
                  className="aspect-square w-full object-cover transition group-hover:scale-105"
                  loading="lazy"
                />
                <span className="block truncate px-2 py-1 text-xs text-gray-500">{f.name}</span>
              </button>
            ))}
          </div>
        ))}
      {tab === "url" && (
        <div className="flex gap-2">
          <input
            className={inputCls}
            placeholder="https://… ou /cms-sites/…/img/foto.webp"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <Btn
            onClick={() => {
              if (url.trim()) {
                onPick(url.trim());
                onClose();
              }
            }}
          >
            Usar
          </Btn>
        </div>
      )}
      {pendingCrop && (
        <ImageCropCompressModal
          open={Boolean(pendingCrop)}
          file={pendingCrop.file}
          spec={pendingCrop.spec}
          reason={pendingCrop.reason}
          onCancel={() => setPendingCrop(null)}
          onConfirm={async (res) => {
            const origSize = pendingCrop.file.size;
            setPendingCrop(null);
            await uploadFinalFile(
              res.file,
              `Imagem recortada (${res.width}×${res.height} px · ${fmtBytes(res.file.size)}${
                res.compressed ? `, reduzida de ${fmtBytes(origSize)}` : ""
              }) e enviada`,
            );
          }}
        />
      )}
    </Modal>
  );
}

export function ImageInput({
  value,
  onChange,
  imageSpec,
}: {
  value: string;
  onChange: (v: string) => void;
  imageSpec?: ImageUploadSpec;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-24 w-32 flex-none cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-gray-300 bg-gray-50 text-2xl hover:border-brand-500 dark:border-gray-700 dark:bg-white/[0.03]"
        aria-label="Escolher imagem"
      >
        {value ? <img src={imgSrc(value)} alt="" className="h-full w-full object-cover" /> : "＋"}
      </button>
      <div className="min-w-0 flex-1 space-y-2">
        <input
          className={inputCls}
          value={value || ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Nenhuma imagem"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Btn size="sm" variant="outline" onClick={() => setOpen(true)}>
            Escolher
          </Btn>
          {value && (
            <Btn size="sm" variant="ghost" onClick={() => onChange("")}>
              Remover
            </Btn>
          )}
          {imageSpec?.label && (
            <span className="text-[11px] text-gray-500 dark:text-gray-400">{imageSpec.label}</span>
          )}
        </div>
      </div>
      <MediaPicker open={open} onClose={() => setOpen(false)} onPick={onChange} imageSpec={imageSpec} />
    </div>
  );
}

export function MediaFileInput({
  value,
  onChange,
  accept = "video/mp4,video/webm,audio/mpeg,application/pdf",
  placeholder = "URL do arquivo ou enviar do computador",
  title = "Escolher arquivo de mídia",
}: {
  value: string;
  onChange: (v: string) => void;
  accept?: string;
  placeholder?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          className={inputCls}
          value={value || ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
        />
        <Btn size="sm" variant="outline" onClick={() => setOpen(true)}>
          Enviar / Escolher
        </Btn>
        {value && (
          <Btn size="sm" variant="ghost" onClick={() => onChange("")}>
            Limpar
          </Btn>
        )}
      </div>
      <MediaPicker open={open} onClose={() => setOpen(false)} onPick={onChange} accept={accept} title={title} />
    </div>
  );
}

const relCache: Record<string, Promise<Item[]>> = {};
const sectionsCache: Record<string, Promise<Section[]>> = {};

export interface FieldGridContext {
  collectionKey?: string;
  allSites?: Site[];
  selectedSites?: string[];
}

export function SectionTargetInput({
  id,
  value,
  onChange,
  allSites = [],
  selectedSites = [],
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  allSites?: Site[];
  selectedSites?: string[];
}) {
  const [sectionsBySite, setSectionsBySite] = useState<Record<string, Section[]>>({});
  const [loading, setLoading] = useState(false);

  const targetSites = useMemo(() => {
    if (selectedSites.length > 0) {
      const matched = allSites.filter((s) => selectedSites.includes(s.slug));
      if (matched.length > 0) return matched;
    }
    return allSites;
  }, [allSites, selectedSites]);

  const siteSlugsKey = targetSites.map((s) => s.slug).join("|");

  useEffect(() => {
    const slugs = siteSlugsKey ? siteSlugsKey.split("|") : [];
    if (slugs.length === 0) return;
    let alive = true;
    setLoading(true);
    Promise.all(
      slugs.map(async (slug) => {
        const list = await (sectionsCache[slug] ||= cmsApi.sections(slug).catch(() => []));
        return [slug, list] as const;
      }),
    )
      .then((entries) => {
        if (!alive) return;
        const next: Record<string, Section[]> = {};
        for (const [slug, list] of entries) {
          next[slug] = [...list].sort((a, b) => (a.sort || 0) - (b.sort || 0));
        }
        setSectionsBySite(next);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [siteSlugsKey]);

  const knownValues = useMemo(() => {
    const set = new Set<string>();
    for (const s of targetSites) {
      set.add(`${s.slug}:__after_hero`);
      set.add(`${s.slug}:__before_footer`);
      for (const sec of sectionsBySite[s.slug] ?? []) {
        set.add(`${s.slug}:${sec.key}`);
      }
    }
    return set;
  }, [targetSites, sectionsBySite]);

  const hasCustomLegacyValue = Boolean(value && !knownValues.has(value));

  return (
    <div className="space-y-2">
      <select
        id={id}
        className={inputCls}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">
          {loading ? "Carregando páginas e seções…" : "Selecione a página e a seção onde o carrossel aparece…"}
        </option>
        {hasCustomLegacyValue && (
          <option value={value}>Posição atual (personalizada): {value}</option>
        )}
        {targetSites.map((site) => {
          const secs = sectionsBySite[site.slug] ?? [];
          return (
            <optgroup key={site.slug} label={`${site.name} (/lp/${site.slug})`}>
              <option value={`${site.slug}:__after_hero`}>
                ⭐ {site.name} — Topo da página (logo após o Hero)
              </option>
              {secs.map((sec) => (
                <option key={`${site.slug}:${sec.key}`} value={`${site.slug}:${sec.key}`}>
                  {site.name} → {sec.label || sec.key} (#{sec.key}
                  {sec.visible ? "" : " · oculta"})
                </option>
              ))}
              <option value={`${site.slug}:__before_footer`}>
                ⬇️ {site.name} — Fim da página (antes do rodapé)
              </option>
            </optgroup>
          );
        })}
      </select>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        {selectedSites.length > 0
          ? `Listando as seções disponíveis de ${targetSites.map((s) => s.name).join(", ")}. Marque outras páginas em "Aparece nas páginas" à direita para incluí-las.`
          : "Listando todas as páginas e seções disponíveis no CMS."}
      </p>
    </div>
  );
}

export function RelationInput({
  collection,
  value,
  onChange,
}: {
  collection: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const [list, setList] = useState<Item[] | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    (relCache[collection] ||= cmsApi.items(collection)).then(setList).catch(() => setList([]));
  }, [collection]);
  if (!list) return <Spinner />;
  const cur = list.find((i) => i.id === value);
  const res = q ? list.filter((i) => i.title.toLowerCase().includes(q.toLowerCase())).slice(0, 30) : [];
  return (
    <div className="space-y-2">
      {cur ? (
        <div className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800">
          <span className="text-gray-800 dark:text-white/90">{cur.title}</span>
          <Btn size="sm" variant="ghost" onClick={() => onChange("")}>
            Remover
          </Btn>
        </div>
      ) : null}
      <input
        className={inputCls}
        placeholder="Buscar para vincular…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {res.length > 0 && (
        <div className="max-h-56 overflow-y-auto rounded-lg border border-gray-200 dark:border-gray-800">
          {res.map((i) => (
            <button
              type="button"
              key={i.id}
              onClick={() => {
                onChange(i.id);
                setQ("");
              }}
              className="block w-full cursor-pointer px-3 py-2 text-start text-sm text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-white/5"
            >
              {i.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function RepeaterInput({
  fields,
  value,
  onChange,
  maxItems,
  itemContext,
}: {
  fields: FieldDef[];
  value: any[];
  onChange: (v: any[]) => void;
  maxItems?: number;
  itemContext?: FieldGridContext;
}) {
  const rows = Array.isArray(value) ? value : [];
  const atLimit = typeof maxItems === "number" && rows.length >= maxItems;
  const set = (i: number, k: string, v: any) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const move = (i: number, d: number) => {
    const n = [...rows];
    const j = i + d;
    if (j < 0 || j >= n.length) return;
    [n[i], n[j]] = [n[j], n[i]];
    onChange(n);
  };
  return (
    <div className="space-y-3">
      {rows.map((r, i) => (
        <div key={i} className="rounded-xl border border-gray-200 p-4 dark:border-gray-800">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
              Item {i + 1}
              {maxItems ? ` de ${maxItems}` : ""}
            </span>
            <div className="flex gap-1">
              <Btn size="sm" variant="ghost" onClick={() => move(i, -1)} title="Subir">
                ↑
              </Btn>
              <Btn size="sm" variant="ghost" onClick={() => move(i, 1)} title="Descer">
                ↓
              </Btn>
              <Btn
                size="sm"
                variant="ghost"
                onClick={() => onChange(rows.filter((_, j) => j !== i))}
                title="Remover"
              >
                ✕
              </Btn>
            </div>
          </div>
          <FieldGrid fields={fields} data={r} onChange={(k, v) => set(i, k, v)} context={itemContext} />
        </div>
      ))}
      <Btn size="sm" variant="outline" disabled={atLimit} onClick={() => !atLimit && onChange([...rows, {}])}>
        {atLimit ? `Limite de ${maxItems} itens atingido` : "＋ Adicionar item"}
      </Btn>
    </div>
  );
}

export function FieldInput({
  f,
  value,
  onChange,
  context,
}: {
  f: FieldDef;
  value: any;
  onChange: (v: any) => void;
  context?: FieldGridContext;
}) {
  const id = "f-" + f.key;
  if (f.type === "section_target" || (context?.collectionKey === "carrosseis" && f.key === "posicao")) {
    return (
      <SectionTargetInput
        id={id}
        value={value ?? ""}
        onChange={onChange}
        allSites={context?.allSites}
        selectedSites={context?.selectedSites}
      />
    );
  }
  switch (f.type) {
    case "textarea":
    case "richtext": {
      const isOfferDesc = context?.collectionKey === "lojas_ofertas" && f.key === "descricao";
      const strVal = String(value ?? "");
      return (
        <div>
          <textarea
            id={id}
            rows={f.type === "richtext" ? 8 : 4}
            maxLength={isOfferDesc ? 400 : undefined}
            className={cn(inputCls, "h-auto")}
            value={strVal}
            onChange={(e) => onChange(isOfferDesc ? e.target.value.slice(0, 400) : e.target.value)}
          />
          {isOfferDesc && (
            <p className="mt-1 text-right text-[11px] tabular-nums text-gray-400">
              {strVal.length} / 400 caracteres
            </p>
          )}
        </div>
      );
    }
    case "number":
      return (
        <input
          id={id}
          type="number"
          className={inputCls}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
        />
      );
    case "date":
      return (
        <input
          id={id}
          type="date"
          className={inputCls}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "datetime":
      return (
        <input
          id={id}
          type="datetime-local"
          className={inputCls}
          value={toLocalDateTimeInput(value ? String(value) : null)}
          onChange={(e) => onChange(fromLocalDateTimeInput(e.target.value) ?? "")}
        />
      );
    case "boolean":
      return <Toggle id={id} checked={!!value} onChange={onChange} label={value ? "Sim" : "Não"} />;
    case "color":
      return (
        <div className="flex gap-2">
          <input
            type="color"
            className="h-10 w-14 cursor-pointer rounded-lg border border-gray-300 bg-transparent dark:border-gray-700"
            value={value || "#000000"}
            onChange={(e) => onChange(e.target.value)}
            aria-label={f.label}
          />
          <input
            id={id}
            className={inputCls}
            value={value ?? ""}
            onChange={(e) => onChange(e.target.value)}
            placeholder="#0a4169"
          />
        </div>
      );
    case "emoji":
      return (
        <div className="space-y-2">
          <input
            id={id}
            className={inputCls}
            value={value ?? ""}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Emoji ou nome do ícone"
          />
          <div className="flex flex-wrap gap-1">
            {EMOJIS.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => onChange(e)}
                className={cn(
                  "h-9 w-9 cursor-pointer rounded-lg text-lg hover:bg-gray-100 dark:hover:bg-white/5",
                  value === e && "bg-brand-50 ring-1 ring-brand-500 dark:bg-brand-500/15",
                )}
              >
                {e}
              </button>
            ))}
          </div>
        </div>
      );
    case "select":
      return (
        <select id={id} className={inputCls} value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
          <option value="">Selecione…</option>
          {(f.options || []).map((o) => (
            <option key={o} value={o}>
              {f.labels?.[o] ?? o}
            </option>
          ))}
        </select>
      );
    case "multiselect": {
      const v: string[] = Array.isArray(value) ? value : [];
      return (
        <div className="flex flex-wrap gap-2">
          {(f.options || []).map((o) => (
            <button
              type="button"
              key={o}
              onClick={() => onChange(v.includes(o) ? v.filter((x) => x !== o) : [...v, o])}
              className={cn(
                "cursor-pointer rounded-full px-3 py-1.5 text-sm ring-1 ring-inset",
                v.includes(o)
                  ? "bg-brand-500 text-white ring-brand-500"
                  : "text-gray-700 ring-gray-300 dark:text-gray-300 dark:ring-gray-700",
              )}
            >
              {f.labels?.[o] ?? o}
            </button>
          ))}
        </div>
      );
    }
    case "image":
      return (
        <ImageInput
          value={value ?? ""}
          onChange={onChange}
          imageSpec={
            context?.collectionKey === "lojas_ofertas"
              ? {
                  aspectRatio: 1,
                  maxWidth: 1080,
                  maxHeight: 1080,
                  maxBytes: DEFAULT_MAX_AD_BYTES,
                  label: "Oferta / Cupom · 1:1 (1080×1080 px)",
                }
              : context?.collectionKey === "anuncios"
                ? {
                    aspectRatio: null,
                    maxWidth: 2000,
                    maxHeight: 2000,
                    maxBytes: DEFAULT_MAX_AD_BYTES,
                    label: "Anúncio · máx. 2000×2000 px · 5 MB",
                  }
                : undefined
          }
        />
      );
    case "gallery": {
      const v: string[] = Array.isArray(value) ? value : [];
      return (
        <div className="space-y-2">
          {v.map((u, i) => (
            <ImageInput
              key={i}
              value={u}
              onChange={(n) =>
                onChange(n ? v.map((x, j) => (j === i ? n : x)) : v.filter((_, j) => j !== i))
              }
            />
          ))}
          <Btn size="sm" variant="outline" onClick={() => onChange([...v, ""])}>
            ＋ Adicionar imagem
          </Btn>
        </div>
      );
    }
    case "relation":
      return <RelationInput collection={f.collection || "lojas"} value={value ?? ""} onChange={onChange} />;
    case "repeater": {
      const isStoreOffers = context?.collectionKey === "lojas" && f.key === "ofertas";
      return (
        <RepeaterInput
          fields={f.fields || []}
          value={value}
          onChange={onChange}
          maxItems={isStoreOffers ? 8 : undefined}
          itemContext={isStoreOffers ? { ...context, collectionKey: "lojas_ofertas" } : context}
        />
      );
    }
    default:
      return (
        <>
          <input
            id={id}
            type={f.type === "url" ? "url" : "text"}
            list={f.options ? id + "-l" : undefined}
            className={inputCls}
            value={value ?? ""}
            onChange={(e) => onChange(e.target.value)}
          />
          {f.options && (
            <datalist id={id + "-l"}>
              {f.options.map((o) => (
                <option key={o} value={o} />
              ))}
            </datalist>
          )}
        </>
      );
  }
}

export function FieldGrid({
  fields,
  data,
  onChange,
  context,
}: {
  fields: FieldDef[];
  data: Record<string, any>;
  onChange: (k: string, v: any) => void;
  context?: FieldGridContext;
}) {
  return (
    <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2">
      {fields.map((f) => (
        <div key={f.key} className={f.width === "half" ? "" : "md:col-span-2"}>
          <Label htmlFor={"f-" + f.key} hint={f.required ? "*" : undefined}>
            {f.label}
          </Label>
          <FieldInput f={f} value={data?.[f.key]} onChange={(v) => onChange(f.key, v)} context={context} />
          {f.help && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{f.help}</p>}
        </div>
      ))}
    </div>
  );
}
