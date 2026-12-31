"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  compressImageFile,
  DEFAULT_MAX_AD_BYTES,
  fmtBytes,
  ImageCropCompressModal,
  inspectImageAgainstSpec,
  type ImageUploadSpec,
} from "@/components/cms-v2/ImageCropCompressModal";
import { Badge, Btn, Card, cn, inputCls, Label, Toggle } from "@/components/cms-v2/ui";
import { imgSrc, type Item, type Status } from "@/lib/cms-v2/types";
import {
  MAX_OFFER_DESC_LEN,
  MAX_STORE_OFFERS,
  OFFER_IMAGE_SPEC,
  parseStoreLpActive,
  sanitizeStoreOffers,
  sanitizeStoreOtherUnits,
  slugifyStoreName,
  STORE_BANNER_SPEC,
  STORE_LOGO_SPEC,
  type StoreOfferCard,
  type StoreOtherUnit,
} from "@/lib/portal/store-lp";

export interface StoreEditorSavePayload {
  title: string;
  status?: Status;
  data: Record<string, unknown>;
}

const STORE_TYPES = ["Loja", "Quiosque", "Sala", "Âncora", "Serviço"];
const FLOOR_OPTIONS = ["Térreo", "1º piso", "2º piso", "3º piso", "G1", "G2", "Academia"];

function ImageSlotField({
  label,
  help,
  value,
  onChange,
  spec,
  uploadImage,
  aspectClass = "h-24 w-24",
  onNotice,
}: {
  label: string;
  help?: string;
  value: string;
  onChange: (url: string) => void;
  spec: ImageUploadSpec;
  uploadImage: (file: File) => Promise<string>;
  aspectClass?: string;
  onNotice: (msg: string, type?: "ok" | "error") => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [cropState, setCropState] = useState<{ file: File; reason: string } | null>(null);

  const performUpload = async (file: File, note?: string) => {
    setBusy(true);
    try {
      const url = await uploadImage(file);
      onChange(url);
      onNotice(note || "Imagem enviada com sucesso.", "ok");
    } catch (e: unknown) {
      onNotice(e instanceof Error ? e.message : "Erro ao enviar imagem.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleFilePick = async (files: FileList | null) => {
    if (!files?.length) return;
    const raw = files[0];
    if (inputRef.current) inputRef.current.value = "";
    const isRaster =
      raw.type.startsWith("image/") && !raw.type.includes("svg") && !raw.type.includes("gif");
    if (!isRaster) {
      await performUpload(raw);
      return;
    }
    setBusy(true);
    try {
      const check = await inspectImageAgainstSpec(raw, spec);
      if (check.needsCrop) {
        setBusy(false);
        setCropState({ file: raw, reason: check.reason });
        return;
      }
      if (check.needsCompress) {
        const res = await compressImageFile(raw, spec);
        await performUpload(
          res.file,
          `Imagem otimizada (${res.width}×${res.height} px · ${fmtBytes(res.file.size)}) e enviada.`,
        );
        return;
      }
    } catch (e: unknown) {
      onNotice(e instanceof Error ? e.message : "Não foi possível ler a imagem.", "error");
      setBusy(false);
      return;
    }
    setBusy(false);
    await performUpload(raw);
  };

  return (
    <div>
      <Label>{label}</Label>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className={cn(
            "relative flex shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-gray-300 bg-gray-50 text-xl text-gray-400 transition hover:border-brand-500 dark:border-gray-700 dark:bg-white/[0.03]",
            aspectClass,
          )}
          title="Clique para enviar uma imagem"
        >
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imgSrc(value)} alt={label} className="h-full w-full object-cover" />
          ) : (
            <span>＋</span>
          )}
        </button>

        <div className="min-w-0 flex-1 space-y-2">
          <input
            type="text"
            className={inputCls}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Envie do computador ou cole uma URL de imagem"
          />
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleFilePick(e.target.files)}
            />
            <Btn size="sm" variant="outline" disabled={busy} onClick={() => inputRef.current?.click()}>
              {busy ? "Enviando…" : value ? "Trocar imagem" : "Enviar imagem"}
            </Btn>
            {value && (
              <Btn size="sm" variant="ghost" disabled={busy} onClick={() => onChange("")}>
                Remover
              </Btn>
            )}
            <span className="text-[11px] text-gray-500 dark:text-gray-400">
              {spec.label || `${spec.maxWidth}×${spec.maxHeight} px`}
            </span>
          </div>
          {help && <p className="text-xs text-gray-500 dark:text-gray-400">{help}</p>}
        </div>
      </div>

      {cropState && (
        <ImageCropCompressModal
          open
          file={cropState.file}
          spec={spec}
          reason={cropState.reason}
          onCancel={() => setCropState(null)}
          onConfirm={async (res) => {
            const origSize = cropState.file.size;
            setCropState(null);
            await performUpload(
              res.file,
              `Imagem recortada (${res.width}×${res.height} px · ${fmtBytes(res.file.size)}${
                res.compressed ? `, reduzida de ${fmtBytes(origSize)}` : ""
              }) e enviada.`,
            );
          }}
        />
      )}
    </div>
  );
}

export default function StoreLandingEditor({
  mode,
  store,
  siteSlug,
  siteName,
  onSave,
  uploadImage,
  onBack,
  onNotice,
}: {
  mode: "admin" | "merchant";
  store: Item;
  siteSlug: string;
  siteName: string;
  onSave: (payload: StoreEditorSavePayload) => Promise<Item | void>;
  uploadImage: (file: File) => Promise<string>;
  onBack?: () => void;
  onNotice: (msg: string, type?: "ok" | "error") => void;
}) {
  const initData = store.data || {};
  const [tab, setTab] = useState<"geral" | "ofertas" | "contato">("geral");
  const [busy, setBusy] = useState(false);

  const [title, setTitle] = useState(store.title || "");
  const [status, setStatus] = useState<Status>(store.status || "published");
  const [lpActive, setLpActive] = useState<boolean>(parseStoreLpActive(initData));
  const [slug, setSlug] = useState<string>(
    typeof initData.slug === "string" && initData.slug.trim()
      ? initData.slug.trim()
      : slugifyStoreName(store.title || "loja"),
  );
  const [tipo, setTipo] = useState<string>(String(initData.tipo || "Loja"));
  const [piso, setPiso] = useState<string>(String(initData.piso || ""));
  const [numero, setNumero] = useState<string>(String(initData.numero || ""));
  const [segmento, setSegmento] = useState<string>(String(initData.segmento || ""));
  const [horario, setHorario] = useState<string>(String(initData.horario || ""));
  const [descricao, setDescricao] = useState<string>(String(initData.descricao || ""));

  const [logo, setLogo] = useState<string>(String(initData.logo || ""));
  const [banner, setBanner] = useState<string>(String(initData.banner || ""));
  const [imagem, setImagem] = useState<string>(String(initData.imagem || ""));

  const [whatsapp, setWhatsapp] = useState<string>(String(initData.whatsapp || ""));
  const [telefone, setTelefone] = useState<string>(String(initData.telefone || ""));
  const [email, setEmail] = useState<string>(String(initData.email || ""));
  const [website, setWebsite] = useState<string>(String(initData.site || ""));
  const [instagram, setInstagram] = useState<string>(String(initData.instagram || ""));
  const [facebook, setFacebook] = useState<string>(String(initData.facebook || ""));
  const [tiktok, setTiktok] = useState<string>(String(initData.tiktok || ""));
  const [youtube, setYoutube] = useState<string>(String(initData.youtube || ""));

  const [otherUnits, setOtherUnits] = useState<StoreOtherUnit[]>(() =>
    sanitizeStoreOtherUnits(initData.outras_unidades),
  );
  const [offers, setOffers] = useState<StoreOfferCard[]>(() =>
    sanitizeStoreOffers(initData.ofertas),
  );

  const normalizedSlug = useMemo(() => slugifyStoreName(slug || title || "loja"), [slug, title]);
  const cleanSiteSlug = siteSlug.trim();
  const publicPath = cleanSiteSlug
    ? `/lp/${encodeURIComponent(cleanSiteSlug)}/lojas/${encodeURIComponent(normalizedSlug)}`
    : "";
  const previewPath = publicPath ? `${publicPath}?preview=1` : "";

  const copyPublicUrl = () => {
    if (!publicPath) {
      onNotice("Vincule a loja a um empreendimento antes de copiar o link.", "error");
      return;
    }
    const full = typeof window !== "undefined" ? `${window.location.origin}${publicPath}` : publicPath;
    navigator.clipboard
      ?.writeText(full)
      .then(() => onNotice("Link da loja copiado!", "ok"))
      .catch(() => onNotice("Não foi possível copiar automaticamente.", "error"));
  };

  const addOffer = () => {
    if (offers.length >= MAX_STORE_OFFERS) {
      onNotice(`Limite máximo de ${MAX_STORE_OFFERS} cards de ofertas/cupons atingido.`, "error");
      return;
    }
    setOffers((prev) => [
      ...prev,
      {
        id: `offer-${Date.now().toString(36)}`,
        titulo: "",
        badge: "",
        descricao: "",
        imagem: "",
        link: "",
        cta_texto: "Aproveitar oferta",
      },
    ]);
  };

  const updateOffer = (idx: number, patch: Partial<StoreOfferCard>) => {
    setOffers((prev) =>
      prev.map((o, i) => {
        if (i !== idx) return o;
        const next = { ...o, ...patch };
        if (next.descricao.length > MAX_OFFER_DESC_LEN) {
          next.descricao = next.descricao.slice(0, MAX_OFFER_DESC_LEN);
        }
        return next;
      }),
    );
  };

  const moveOffer = (idx: number, delta: number) => {
    setOffers((prev) => {
      const target = idx + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return copy;
    });
  };

  const removeOffer = (idx: number) => {
    setOffers((prev) => prev.filter((_, i) => i !== idx));
  };

  const addUnit = () => {
    setOtherUnits((prev) => [...prev, { nome: "", endereco: "", telefone: "", link: "" }]);
  };

  const updateUnit = (idx: number, patch: Partial<StoreOtherUnit>) => {
    setOtherUnits((prev) => prev.map((u, i) => (i === idx ? { ...u, ...patch } : u)));
  };

  const removeUnit = (idx: number) => {
    setOtherUnits((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    if (!title.trim()) {
      onNotice("Informe o nome da loja.", "error");
      return;
    }
    setBusy(true);
    try {
      const nextData: Record<string, unknown> = {
        ...initData,
        slug: normalizedSlug,
        lp_ativa: lpActive,
        tipo,
        piso,
        numero,
        segmento,
        horario,
        descricao,
        logo,
        banner,
        imagem,
        whatsapp,
        telefone,
        email,
        site: website,
        instagram,
        facebook,
        tiktok,
        youtube,
        outras_unidades: otherUnits.filter((u) => u.nome.trim() || u.endereco.trim()),
        ofertas: offers
          .slice(0, MAX_STORE_OFFERS)
          .filter((o) => o.titulo.trim() || o.descricao.trim() || o.imagem.trim())
          .map((o) => ({
            ...o,
            descricao: o.descricao.slice(0, MAX_OFFER_DESC_LEN),
          })),
      };

      const saved = await onSave({
        title: title.trim(),
        ...(mode === "admin" ? { status } : {}),
        data: nextData,
      });

      if (saved && saved.data && typeof saved.data.slug === "string") {
        setSlug(saved.data.slug);
      }
      onNotice("Landing Page da loja salva com sucesso!", "ok");
    } catch (e: unknown) {
      onNotice(e instanceof Error ? e.message : "Erro ao salvar alterações.", "error");
    } finally {
      setBusy(false);
    }
  };

  const facadeSpec: ImageUploadSpec = {
    aspectRatio: 4 / 3,
    maxWidth: 1200,
    maxHeight: 900,
    maxBytes: DEFAULT_MAX_AD_BYTES,
    label: "Fachada / Card · 4:3 (1200×900 px)",
  };

  return (
    <div className="space-y-6">
      {/* Barra de status e ações da LP */}
      <Card>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {onBack && (
                <Btn size="sm" variant="ghost" onClick={onBack}>
                  ← Voltar à lista
                </Btn>
              )}
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">{title || store.title}</h2>
              <Badge color={lpActive ? "success" : "warning"}>
                {lpActive ? "LP Ativa (clicável no site)" : "LP Desativada (card sem clique)"}
              </Badge>
              {mode === "admin" && (
                <Badge color={status === "published" ? "blue" : "gray"}>
                  {status === "published" ? "Loja visível no site" : "Loja oculta no site"}
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
              <span>{siteName}</span>
              <span>·</span>
              {publicPath ? (
                <>
                  <code className="rounded bg-gray-100 px-2 py-0.5 text-gray-800 dark:bg-white/10 dark:text-gray-200">
                    {publicPath}
                  </code>
                  <button
                    type="button"
                    onClick={copyPublicUrl}
                    className="cursor-pointer font-semibold text-brand-600 hover:underline dark:text-brand-400"
                  >
                    Copiar link
                  </button>
                </>
              ) : (
                <span className="text-amber-600">Vincule a um empreendimento para gerar o link público</span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {publicPath ? (
              <a
                href={lpActive ? publicPath : previewPath}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium text-gray-700 transition hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-white/5"
              >
                {lpActive ? "Abrir Landing Page ↗" : "Pré-visualizar ↗"}
              </a>
            ) : null}
            <Btn onClick={handleSave} disabled={busy}>
              {busy ? "Salvando…" : "Salvar Landing Page"}
            </Btn>
          </div>
        </div>

        <div className="mt-5 grid gap-4 border-t border-gray-100 pt-4 sm:grid-cols-2 dark:border-gray-800">
          <div className="flex items-center justify-between rounded-xl border border-gray-200 p-3.5 dark:border-gray-800">
            <div className="pr-3">
              <p className="text-sm font-semibold text-gray-800 dark:text-white/90">
                Ativar Landing Page da loja
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Quando desativada, o card desta loja na página de lojas não possui link de clique.
              </p>
            </div>
            <Toggle checked={lpActive} onChange={setLpActive} />
          </div>

          {mode === "admin" ? (
            <div className="flex items-center justify-between rounded-xl border border-gray-200 p-3.5 dark:border-gray-800">
              <div className="pr-3">
                <p className="text-sm font-semibold text-gray-800 dark:text-white/90">
                  Exibir loja no site do shopping
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Controla se a loja aparece listada em /lp/{siteSlug}/lojas.
                </p>
              </div>
              <Toggle
                checked={status === "published"}
                onChange={(v) => setStatus(v ? "published" : "draft")}
              />
            </div>
          ) : (
            <div className="flex items-center rounded-xl border border-gray-200 bg-gray-50/70 p-3.5 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/[0.02] dark:text-gray-400">
              {store.status === "published" ? (
                <span>
                  ✅ Sua loja está <strong className="text-emerald-600">ativa</strong> no diretório do {siteName}. Ative o botão ao lado quando quiser publicar sua landing page personalizada.
                </span>
              ) : (
                <span>
                  ⚠️ Sua loja está temporariamente oculta no diretório pela administração do {siteName}. Você pode continuar editando e pré-visualizando sua página normalmente.
                </span>
              )}
            </div>
          )}
        </div>
      </Card>

      {/* Abas de edição */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["geral", "🏪 Dados, Banner & Identidade"],
            ["ofertas", `🏷️ Ofertas e Cupons (${offers.length}/${MAX_STORE_OFFERS})`],
            ["contato", "📞 Contato, Redes & Unidades"],
          ] as const
        ).map(([k, label]) => (
          <Btn
            key={k}
            size="sm"
            variant={tab === k ? "primary" : "outline"}
            onClick={() => setTab(k)}
          >
            {label}
          </Btn>
        ))}
      </div>

      {/* ABA 1: Dados Gerais, Logo, Banner e Localização */}
      {tab === "geral" && (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <Card title="Informações principais e localização">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="md:col-span-2">
                <Label htmlFor="slp-title" hint="*">
                  Nome da loja
                </Label>
                <input
                  id="slp-title"
                  className={inputCls}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex.: Renner, Kopenhagen, Cacau Show"
                />
              </div>

              <div className="md:col-span-2">
                <Label htmlFor="slp-slug" hint="URL personalizada">
                  Link direto (slug)
                </Label>
                <div className="flex gap-2">
                  <input
                    id="slp-slug"
                    className={inputCls}
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    placeholder="minha-loja"
                  />
                  <Btn
                    size="sm"
                    variant="outline"
                    onClick={() => setSlug(slugifyStoreName(title))}
                  >
                    Gerar do nome
                  </Btn>
                </div>
                <p className="mt-1 text-xs text-gray-500">
                  Endereço final: <code>{publicPath}</code>
                </p>
              </div>

              <div>
                <Label htmlFor="slp-tipo">Tipo</Label>
                <select
                  id="slp-tipo"
                  className={inputCls}
                  value={tipo}
                  onChange={(e) => setTipo(e.target.value)}
                >
                  {STORE_TYPES.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label htmlFor="slp-segmento">Segmento</Label>
                <input
                  id="slp-segmento"
                  className={inputCls}
                  value={segmento}
                  onChange={(e) => setSegmento(e.target.value)}
                  placeholder="Ex.: Moda feminina, Gastronomia"
                />
              </div>

              <div>
                <Label htmlFor="slp-piso">Piso no shopping</Label>
                <input
                  id="slp-piso"
                  list="slp-floor-opts"
                  className={inputCls}
                  value={piso}
                  onChange={(e) => setPiso(e.target.value)}
                  placeholder="Ex.: 1º piso"
                />
                <datalist id="slp-floor-opts">
                  {FLOOR_OPTIONS.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
              </div>

              <div>
                <Label htmlFor="slp-numero">Número da loja / unidade</Label>
                <input
                  id="slp-numero"
                  className={inputCls}
                  value={numero}
                  onChange={(e) => setNumero(e.target.value)}
                  placeholder="Ex.: 104 / Quiosque 12"
                />
              </div>

              <div className="md:col-span-2">
                <Label htmlFor="slp-horario">Horário de funcionamento</Label>
                <input
                  id="slp-horario"
                  className={inputCls}
                  value={horario}
                  onChange={(e) => setHorario(e.target.value)}
                  placeholder="Ex.: Seg. a sáb. 10h às 22h · Dom. 12h às 20h"
                />
              </div>

              <div className="md:col-span-2">
                <Label htmlFor="slp-desc">Descrição completa da loja</Label>
                <textarea
                  id="slp-desc"
                  rows={5}
                  className={cn(inputCls, "h-auto")}
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  placeholder="Conte sobre a marca, produtos, serviços e diferenciais da sua loja no shopping..."
                />
              </div>
            </div>
          </Card>

          <Card title="Identidade visual (Logo, Banner e Fachada)">
            <div className="space-y-6">
              <ImageSlotField
                label="Logo em destaque"
                help="Exibida no topo da landing page e no diretório quando não houver foto de fachada."
                value={logo}
                onChange={setLogo}
                spec={STORE_LOGO_SPEC}
                uploadImage={uploadImage}
                aspectClass="h-24 w-24"
                onNotice={onNotice}
              />

              <ImageSlotField
                label="Banner do Hero (capa da Landing Page)"
                help="Imagem horizontal ampla para o cabeçalho principal da página da loja."
                value={banner}
                onChange={setBanner}
                spec={STORE_BANNER_SPEC}
                uploadImage={uploadImage}
                aspectClass="h-24 w-40"
                onNotice={onNotice}
              />

              <ImageSlotField
                label="Foto da fachada / card no diretório"
                help="Imagem exibida no card da loja na página /lojas."
                value={imagem}
                onChange={setImagem}
                spec={facadeSpec}
                uploadImage={uploadImage}
                aspectClass="h-24 w-32"
                onNotice={onNotice}
              />
            </div>
          </Card>
        </div>
      )}

      {/* ABA 2: Ofertas, Promoções e Cupons (até 8 cards, 1:1 1080×1080, 400 chars) */}
      {tab === "ofertas" && (
        <Card
          title="Ofertas, Promoções e Cupons"
          actions={
            <Btn
              size="sm"
              onClick={addOffer}
              disabled={offers.length >= MAX_STORE_OFFERS}
            >
              ＋ Adicionar card ({offers.length}/{MAX_STORE_OFFERS})
            </Btn>
          }
        >
          <p className="mb-4 text-xs text-gray-500 dark:text-gray-400">
            Crie até {MAX_STORE_OFFERS} cards com imagem 1:1 (1080×1080 px), descrição de até {MAX_OFFER_DESC_LEN} caracteres e link personalizado.
          </p>
          {offers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-300 px-6 py-12 text-center dark:border-gray-700">
              <p className="text-3xl" aria-hidden="true">🏷️</p>
              <p className="mt-2 text-sm font-semibold text-gray-800 dark:text-white/90">
                Nenhuma oferta, promoção ou cupom cadastrado ainda
              </p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                Adicione até {MAX_STORE_OFFERS} cards promocionais com imagem quadrada (1080×1080) e link direto para WhatsApp, e-commerce ou cupom.
              </p>
              <div className="mt-4">
                <Btn size="sm" onClick={addOffer}>
                  ＋ Criar primeiro card de oferta
                </Btn>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {offers.map((offer, idx) => (
                <div
                  key={offer.id}
                  className="rounded-2xl border border-gray-200 p-4 sm:p-5 dark:border-gray-800"
                >
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-3 dark:border-gray-800">
                    <div className="flex items-center gap-2">
                      <Badge color="blue">Card {idx + 1} de {MAX_STORE_OFFERS}</Badge>
                      <span className="text-sm font-semibold text-gray-800 dark:text-white/90">
                        {offer.titulo || "Nova oferta"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Btn
                        size="sm"
                        variant="ghost"
                        disabled={idx === 0}
                        onClick={() => moveOffer(idx, -1)}
                        title="Mover para cima"
                      >
                        ↑
                      </Btn>
                      <Btn
                        size="sm"
                        variant="ghost"
                        disabled={idx === offers.length - 1}
                        onClick={() => moveOffer(idx, 1)}
                        title="Mover para baixo"
                      >
                        ↓
                      </Btn>
                      <Btn
                        size="sm"
                        variant="ghost"
                        onClick={() => removeOffer(idx)}
                        title="Remover card"
                      >
                        ✕
                      </Btn>
                    </div>
                  </div>

                  <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
                    <ImageSlotField
                      label="Imagem 1:1 (1080×1080)"
                      help="Proporção quadrada 1:1. Imagens em outro formato abrem o recorte automático."
                      value={offer.imagem}
                      onChange={(url) => updateOffer(idx, { imagem: url })}
                      spec={OFFER_IMAGE_SPEC}
                      uploadImage={uploadImage}
                      aspectClass="h-28 w-28"
                      onNotice={onNotice}
                    />

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <Label hint="*">Título da oferta / cupom</Label>
                        <input
                          className={inputCls}
                          value={offer.titulo}
                          maxLength={120}
                          onChange={(e) => updateOffer(idx, { titulo: e.target.value })}
                          placeholder="Ex.: 20% OFF na coleção de verão"
                        />
                      </div>

                      <div>
                        <Label hint="opcional">Selo / Etiqueta</Label>
                        <input
                          className={inputCls}
                          value={offer.badge}
                          maxLength={40}
                          onChange={(e) => updateOffer(idx, { badge: e.target.value })}
                          placeholder="Ex.: CUPOM, 20% OFF, LANÇAMENTO"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <div className="flex items-center justify-between">
                          <Label>Descrição da oferta</Label>
                          <span
                            className={cn(
                              "text-xs tabular-nums",
                              offer.descricao.length >= MAX_OFFER_DESC_LEN
                                ? "font-semibold text-amber-600"
                                : "text-gray-400",
                            )}
                          >
                            {offer.descricao.length} / {MAX_OFFER_DESC_LEN} caracteres
                          </span>
                        </div>
                        <textarea
                          rows={3}
                          maxLength={MAX_OFFER_DESC_LEN}
                          className={cn(inputCls, "h-auto")}
                          value={offer.descricao}
                          onChange={(e) => updateOffer(idx, { descricao: e.target.value })}
                          placeholder="Descreva as condições, validade ou benefícios da oferta/cupom (até 400 caracteres)..."
                        />
                      </div>

                      <div>
                        <Label>Link personalizado</Label>
                        <input
                          type="url"
                          className={inputCls}
                          value={offer.link}
                          onChange={(e) => updateOffer(idx, { link: e.target.value })}
                          placeholder="https://... ou https://wa.me/..."
                        />
                      </div>

                      <div>
                        <Label hint="opcional">Texto do botão</Label>
                        <input
                          className={inputCls}
                          value={offer.cta_texto}
                          maxLength={50}
                          onChange={(e) => updateOffer(idx, { cta_texto: e.target.value })}
                          placeholder="Ex.: Resgatar cupom"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* ABA 3: Contato, Redes Sociais e Outras Unidades */}
      {tab === "contato" && (
        <div className="space-y-6">
          <Card title="Canais de atendimento e redes sociais">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <Label htmlFor="slp-wa">WhatsApp</Label>
                <input
                  id="slp-wa"
                  className={inputCls}
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="(13) 99999-9999"
                />
              </div>
              <div>
                <Label htmlFor="slp-tel">Telefone</Label>
                <input
                  id="slp-tel"
                  className={inputCls}
                  value={telefone}
                  onChange={(e) => setTelefone(e.target.value)}
                  placeholder="(13) 3472-0000"
                />
              </div>
              <div>
                <Label htmlFor="slp-email">E-mail de contato</Label>
                <input
                  id="slp-email"
                  type="email"
                  className={inputCls}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="contato@sualoja.com.br"
                />
              </div>
              <div>
                <Label htmlFor="slp-site">Site / Link principal</Label>
                <input
                  id="slp-site"
                  type="url"
                  className={inputCls}
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="https://www.sualoja.com.br"
                />
              </div>
              <div>
                <Label htmlFor="slp-ig">Instagram</Label>
                <input
                  id="slp-ig"
                  className={inputCls}
                  value={instagram}
                  onChange={(e) => setInstagram(e.target.value)}
                  placeholder="@sualoja ou https://instagram.com/sualoja"
                />
              </div>
              <div>
                <Label htmlFor="slp-fb">Facebook</Label>
                <input
                  id="slp-fb"
                  className={inputCls}
                  value={facebook}
                  onChange={(e) => setFacebook(e.target.value)}
                  placeholder="https://facebook.com/sualoja"
                />
              </div>
              <div>
                <Label htmlFor="slp-tt">TikTok</Label>
                <input
                  id="slp-tt"
                  className={inputCls}
                  value={tiktok}
                  onChange={(e) => setTiktok(e.target.value)}
                  placeholder="@sualoja ou https://tiktok.com/@sualoja"
                />
              </div>
              <div>
                <Label htmlFor="slp-yt">YouTube</Label>
                <input
                  id="slp-yt"
                  className={inputCls}
                  value={youtube}
                  onChange={(e) => setYoutube(e.target.value)}
                  placeholder="https://youtube.com/@sualoja"
                />
              </div>
            </div>
          </Card>

          <Card
            title="Outras unidades"
            actions={
              <Btn size="sm" variant="outline" onClick={addUnit}>
                ＋ Adicionar unidade
              </Btn>
            }
          >
            <p className="mb-4 text-xs text-gray-500 dark:text-gray-400">
              Adicione outras unidades ou filiais da sua marca (exibido apenas se houver itens cadastrados).
            </p>
            {otherUnits.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Nenhuma outra unidade cadastrada. Clique em &ldquo;Adicionar unidade&rdquo; caso possua outras filiais.
              </p>
            ) : (
              <div className="space-y-4">
                {otherUnits.map((u, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-gray-200 p-4 dark:border-gray-800"
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                        Unidade {idx + 1}
                      </span>
                      <Btn size="sm" variant="ghost" onClick={() => removeUnit(idx)}>
                        Remover ✕
                      </Btn>
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div>
                        <Label>Nome da unidade</Label>
                        <input
                          className={inputCls}
                          value={u.nome}
                          onChange={(e) => updateUnit(idx, { nome: e.target.value })}
                          placeholder="Ex.: Unidade Santos — Gonzaga"
                        />
                      </div>
                      <div>
                        <Label>Telefone / WhatsApp</Label>
                        <input
                          className={inputCls}
                          value={u.telefone}
                          onChange={(e) => updateUnit(idx, { telefone: e.target.value })}
                          placeholder="(13) 3288-0000"
                        />
                      </div>
                      <div>
                        <Label>Endereço completo</Label>
                        <input
                          className={inputCls}
                          value={u.endereco}
                          onChange={(e) => updateUnit(idx, { endereco: e.target.value })}
                          placeholder="Av. Ana Costa, 500 — Gonzaga, Santos/SP"
                        />
                      </div>
                      <div>
                        <Label>Link (Google Maps ou Site)</Label>
                        <input
                          type="url"
                          className={inputCls}
                          value={u.link}
                          onChange={(e) => updateUnit(idx, { link: e.target.value })}
                          placeholder="https://maps.google.com/..."
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Barra inferior de salvamento */}
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-gray-200 pt-4 dark:border-gray-800">
        {onBack && (
          <Btn variant="outline" onClick={onBack} disabled={busy}>
            Cancelar
          </Btn>
        )}
        <Btn onClick={handleSave} disabled={busy}>
          {busy ? "Salvando…" : "Salvar alterações da Landing Page"}
        </Btn>
      </div>
    </div>
  );
}
