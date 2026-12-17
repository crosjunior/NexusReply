"use client";

import { useEffect, useState } from "react";
import type { Site } from "@/lib/cms-v2/types";
import { ImageInput, MediaFileInput } from "./fields";
import { inputCls, Spinner } from "./ui";

type Ov = Record<string, { o: string; v: string; alt?: string; poster?: string }>;
type Found = {
  texts: { id: string; tag: string; text: string }[];
  images: { id: string; src: string; alt: string }[];
  videos: { id: string; src: string; poster: string; label: string }[];
  links: { id: string; href: string; label: string; kind: string }[];
};

async function scan(site: Site, key: string): Promise<Found> {
  const rawUrl = site.url || `/lp/${site.slug}`;
  const full = new URL(rawUrl, window.location.origin);
  let html = "";
  const candidates = [
    `${full.pathname}${full.search ? `${full.search}&preview=1` : "?preview=1"}`,
    full.pathname + full.search,
    full.href,
  ];
  for (const u of candidates) {
    try {
      const r = await fetch(u, { cache: "no-store" });
      if (r.ok) {
        html = await r.text();
        break;
      }
    } catch {
      // tenta o próximo
    }
  }
  if (!html) throw new Error("Não foi possível abrir a página publicada para ler os textos.");
  const doc = new DOMParser().parseFromString(html, "text/html");
  const sec = doc.getElementById(key);
  if (!sec) return { texts: [], images: [], videos: [], links: [] };

  // Extrai mapa window.__IMG se presente na página (ex.: slots data-k)
  let imgMap: Record<string, string> = {};
  const m = html.match(/window\.__IMG\s*=\s*(\{[\s\S]*?\})\s*;/);
  if (m) {
    try {
      imgMap = JSON.parse(m[1]) as Record<string, string>;
    } catch {
      imgMap = {};
    }
  }

  return {
    texts: [...sec.querySelectorAll<HTMLElement>("[data-t]")].map((e) => ({
      id: e.dataset.t!,
      tag: e.tagName.toLowerCase(),
      text: (e.textContent || "").replace(/\s+/g, " ").trim(),
    })),
    images: [...sec.querySelectorAll<HTMLElement>("[data-i]")].map((e) => {
      const k = e.getAttribute("data-k");
      const rawSrc = e.getAttribute("src") || e.getAttribute("href") || (k ? imgMap[k] : "") || "";
      return {
        id: e.dataset.i!,
        src: rawSrc ? new URL(rawSrc, full).href : "",
        alt: e.getAttribute("alt") || e.getAttribute("data-i-label") || "",
      };
    }),
    videos: [...sec.querySelectorAll<HTMLVideoElement>("[data-v]")].map((e) => {
      const srcEl = e.querySelector("source");
      const rawSrc = e.getAttribute("src") || srcEl?.getAttribute("src") || "";
      const rawPoster = e.getAttribute("poster") || "";
      return {
        id: e.dataset.v!,
        src: rawSrc ? new URL(rawSrc, full).href : "",
        poster: rawPoster ? new URL(rawPoster, full).href : "",
        label: e.getAttribute("data-v-label") || e.getAttribute("aria-label") || e.dataset.v!,
      };
    }),
    links: [...sec.querySelectorAll<HTMLElement>("[data-l]")].map((e) => {
      const tag = e.tagName.toLowerCase();
      const rawHref =
        tag === "a"
          ? e.getAttribute("href") || ""
          : tag === "audio"
            ? e.getAttribute("src") || ""
            : e.getAttribute("data-src") || "";
      const kind =
        tag === "audio"
          ? "Áudio"
          : /\.pdf(\?|$)/i.test(rawHref)
            ? "PDF / Planta"
            : tag === "a"
              ? "Link"
              : "Incorporação";
      return {
        id: e.dataset.l!,
        href: rawHref,
        label: e.getAttribute("data-l-label") || (e.textContent || "").replace(/\s+/g, " ").trim() || e.dataset.l!,
        kind,
      };
    }),
  };
}

const TAG: Record<string, string> = {
  h1: "Título",
  h2: "Título",
  h3: "Subtítulo",
  h4: "Subtítulo",
  p: "Parágrafo",
  a: "Link/botão",
  button: "Botão",
  li: "Item",
  span: "Texto",
  b: "Destaque",
  strong: "Destaque",
  small: "Nota",
};

/** Editor dos textos, imagens, vídeos e links fixos de uma seção do layout (aplicados pelo cms-client.js). */
export default function SectionTexts({
  site,
  sectionKey,
  data,
  onChange,
}: {
  site: Site;
  sectionKey: string;
  data: Record<string, any>;
  onChange: (k: "texts" | "images" | "videos" | "links", v: Ov) => void;
}) {
  const [found, setFound] = useState<Found | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    setFound(null);
    setErr("");
    scan(site, sectionKey)
      .then(setFound)
      .catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  }, [site, sectionKey]);

  const texts: Ov = data.texts || {};
  const images: Ov = data.images || {};
  const videos: Ov = data.videos || {};
  const links: Ov = data.links || {};

  const setText = (id: string, o: string, v: string) => {
    const n = { ...texts };
    if (v.trim() === "" || v === o) delete n[id];
    else n[id] = { o, v };
    onChange("texts", n);
  };

  const setImg = (id: string, o: string, v: string) => {
    const n = { ...images };
    if (!v || v === o) delete n[id];
    else n[id] = { o, v };
    onChange("images", n);
  };

  const setVideo = (id: string, o: string, patch: { v?: string; poster?: string }) => {
    const n = { ...videos };
    const cur = n[id] || { o, v: "" };
    const next = { ...cur, o, ...patch };
    if (!next.v && !next.poster) delete n[id];
    else n[id] = next;
    onChange("videos", n);
  };

  const setLink = (id: string, o: string, v: string) => {
    const n = { ...links };
    if (!v || v === o) delete n[id];
    else n[id] = { o, v };
    onChange("links", n);
  };

  if (err) {
    return (
      <p className="rounded-xl bg-warning-50 p-3 text-sm text-warning-700 dark:bg-warning-500/10 dark:text-warning-400">
        {err}
      </p>
    );
  }
  if (!found) return <Spinner label="Lendo a página…" />;
  if (!found.texts.length && !found.images.length && !found.videos.length && !found.links.length) {
    return (
      <p className="text-sm text-gray-500">
        Esta seção não tem textos fixos editáveis (o conteúdo dela vem das coleções).
      </p>
    );
  }

  const shown = found.texts.filter((t) => !q || t.text.toLowerCase().includes(q.toLowerCase()));
  const changed =
    Object.keys(texts).length +
    Object.keys(images).length +
    Object.keys(videos).length +
    Object.keys(links).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">
          {found.texts.length} textos, {found.images.length} imagens
          {found.videos.length ? `, ${found.videos.length} vídeo(s)` : ""}
          {found.links.length ? `, ${found.links.length} link(s)/arquivo(s)` : ""} nesta seção
          {changed ? ` · ${changed} alterados` : ""}. Deixe em branco para manter o original.
        </p>
        <input
          className={inputCls + " sm:max-w-60"}
          placeholder="Filtrar textos"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Filtrar textos"
        />
      </div>
      <ul className="max-h-[52vh] space-y-3 overflow-y-auto pe-1">
        {found.videos.map((vid) => (
          <li key={`v-${vid.id}`} className="space-y-3 rounded-xl border border-brand-200 bg-brand-50/30 p-3 dark:border-brand-500/30 dark:bg-brand-500/5">
            <p className="text-xs text-gray-500">
              <b className="text-gray-800 dark:text-white/90">🎬 Vídeo</b> · {vid.label}
            </p>
            <div className="space-y-1.5">
              <p className="text-xs text-gray-500">URL do vídeo (MP4, WebM ou YouTube) · original: {vid.src}</p>
              <MediaFileInput
                value={videos[vid.id]?.v ?? ""}
                onChange={(v) => setVideo(vid.id, vid.src, { v })}
                accept="video/mp4,video/webm"
                placeholder="Cole URL do vídeo MP4/YouTube ou envie do computador"
                title={`Vídeo: ${vid.label}`}
              />
            </div>
            <div className="space-y-1.5">
              <p className="text-xs text-gray-500">Capa (poster) do vídeo</p>
              <ImageInput
                value={videos[vid.id]?.poster ?? ""}
                onChange={(poster) => setVideo(vid.id, vid.src, { poster })}
              />
            </div>
          </li>
        ))}
        {shown.map((t) => (
          <li key={t.id} className="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
            <p className="mb-1.5 text-xs text-gray-500">
              <b className="text-gray-700 dark:text-gray-300">{TAG[t.tag] || "Texto"}</b> · original: {t.text}
            </p>
            {t.text.length > 70 ? (
              <textarea
                className={inputCls + " h-auto min-h-20"}
                value={texts[t.id]?.v ?? ""}
                placeholder={t.text}
                onChange={(e) => setText(t.id, t.text, e.target.value)}
                aria-label={`Novo texto para: ${t.text.slice(0, 40)}`}
              />
            ) : (
              <input
                className={inputCls}
                value={texts[t.id]?.v ?? ""}
                placeholder={t.text}
                onChange={(e) => setText(t.id, t.text, e.target.value)}
                aria-label={`Novo texto para: ${t.text.slice(0, 40)}`}
              />
            )}
          </li>
        ))}
        {found.images.map((im) => (
          <li
            key={im.id}
            className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 p-3 dark:border-gray-800"
          >
            {im.src ? (
              <img src={im.src} alt="" className="h-16 w-24 rounded-lg object-cover" />
            ) : (
              <div className="flex h-16 w-24 items-center justify-center rounded-lg bg-gray-100 text-xs text-gray-400">
                Sem preview
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="mb-1.5 truncate text-xs text-gray-500">
                <b className="text-gray-700 dark:text-gray-300">Imagem</b> · {im.alt || im.id}
              </p>
              <ImageInput value={images[im.id]?.v ?? ""} onChange={(v) => setImg(im.id, im.src, v)} />
            </div>
          </li>
        ))}
        {found.links.map((lk) => (
          <li key={`l-${lk.id}`} className="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
            <p className="mb-1.5 truncate text-xs text-gray-500">
              <b className="text-gray-700 dark:text-gray-300">{lk.kind}</b> · {lk.label} (original: {lk.href})
            </p>
            <MediaFileInput
              value={links[lk.id]?.v ?? ""}
              onChange={(v) => setLink(lk.id, lk.href, v)}
              accept={lk.kind === "Áudio" ? "audio/*" : "application/pdf,video/*,image/*"}
              placeholder={lk.href}
              title={`${lk.kind}: ${lk.label}`}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
