import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Building2, Film, ImageIcon, Layers, MessageCircle } from "lucide-react";
import { getPublicMapPayload } from "@/lib/maps/public-map";
import { InteractiveMapLoader } from "@/components/maps/InteractiveMapLoader";
import { loadPublicWayfindingPayload } from "@/lib/wayfinding/server";
import EnterprisePortalHeader from "@/components/portal/EnterprisePortalHeader";
import Map3DWayfindingViewer from "@/components/wayfinding/Map3DWayfindingViewer";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const data = await getPublicMapPayload(slug);
  if (data) {
    return {
      title: `Mapa Interativo — ${data.workspaceName}`,
      description: `Explore as plantas por piso, disponibilidade em tempo real e solicite uma proposta para unidades em ${data.workspaceName}.`,
    };
  }
  const wf = await loadPublicWayfindingPayload(slug);
  if (wf) {
    return {
      title: `Diretório de Lojas & Rotas — ${wf.brand.name}`,
      description: `Encontre lojas e trace a menor rota dentro do ${wf.brand.name}.`,
    };
  }
  return { title: "Mapa não encontrado" };
}

export default async function PublicMapPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const pick = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] ?? null : v ?? null;
  };

  const hasWayfindingIntent = Boolean(
    pick("origem") ||
      pick("totem") ||
      pick("totem_id") ||
      pick("destino") ||
      pick("device") ||
      pick("modo") === "diretorio" ||
      pick("modo") === "totem",
  );

  if (hasWayfindingIntent) {
    const wfPayload = await loadPublicWayfindingPayload(slug);
    if (wfPayload) {
      const isTotem =
        pick("device") === "totem" ||
        pick("modo") === "totem" ||
        Boolean(pick("totem_id")) ||
        (Boolean(pick("totem")) && pick("device") !== "mobile");

      return (
        <div className="flex flex-col h-dvh w-full overflow-hidden bg-[#f9fafb]">
          {!isTotem && <EnterprisePortalHeader portalSlug={slug} brand={wfPayload.brand} />}
          <div className="flex-1 min-h-0 relative">
            <Map3DWayfindingViewer
              payload={wfPayload}
              initialOriginSlug={pick("origem")}
              initialTotemId={pick("totem_id")}
              initialTotemCode={pick("totem")}
              initialDestination={pick("destino")}
              initialQuery={pick("q")}
              initialDevice={isTotem ? "totem" : "mobile"}
            />
          </div>
        </div>
      );
    }
  }

  const payload = await getPublicMapPayload(slug);
  if (!payload) {
    const wfFallback = await loadPublicWayfindingPayload(slug);
    if (wfFallback) {
      return (
        <div className="flex flex-col h-dvh w-full overflow-hidden bg-[#f9fafb]">
          <EnterprisePortalHeader portalSlug={slug} brand={wfFallback.brand} />
          <div className="flex-1 min-h-0 relative">
            <Map3DWayfindingViewer payload={wfFallback} initialDevice="web" />
          </div>
        </div>
      );
    }
    notFound();
  }

  const availableCount = payload.units.filter((u) => u.status === "available").length;
  const reservedCount = payload.units.filter((u) => u.status === "reserved").length;
  const leasedCount = payload.units.filter((u) => u.status === "leased").length;

  const waClean = payload.whatsappNumber ? payload.whatsappNumber.replace(/\D/g, "") : "";
  const waGeneralHref = waClean
    ? `https://wa.me/${waClean}?text=${encodeURIComponent(
        `Olá! Gostaria de receber informações sobre espaços disponíveis em ${payload.workspaceName}.`,
      )}`
    : null;

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      {/* Cabeçalho */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            {payload.logoUrl ? (
              <img
                src={payload.logoUrl}
                alt={payload.workspaceName}
                className="h-9 max-w-[140px] object-contain"
              />
            ) : (
              <span
                className="flex h-9 w-9 items-center justify-center rounded-xl text-sm font-bold text-white"
                style={{ backgroundColor: payload.primaryColor }}
              >
                <Building2 className="h-4 w-4" />
              </span>
            )}
            <div>
              <p className="text-sm font-bold text-zinc-900">{payload.workspaceName}</p>
              <p className="text-[11px] text-zinc-500">Mapa Interativo 3D / 2.5D de Unidades</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="#mapa-interativo"
              className="hidden rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 sm:inline-flex"
            >
              Explorar planta
            </a>
            {waGeneralHref && (
              <a
                href={waGeneralHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700"
              >
                <MessageCircle className="h-3.5 w-3.5" /> Comercial
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Banner de aviso quando exibindo planta de exemplo */}
      {payload.isSample && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-xs font-medium text-amber-900">
          <strong>[EXEMPLO / PREENCHER]</strong> — Este workspace ainda não possui unidades publicadas. Exibindo planta
          demonstrativa com 20 unidades em 3 pisos. Cadastre e publique suas plantas em <code>/app/maps</code>.
        </div>
      )}

      {/* Abertura com vídeo + métricas */}
      <section className="relative overflow-hidden bg-zinc-950 text-white">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:items-center lg:py-14">
          <div className="space-y-4 lg:col-span-6">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-200">
              <Layers className="h-3.5 w-3.5" /> {payload.floors.length} piso(s) • {payload.units.length} unidade(s)
            </span>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-4xl">
              Escolha o espaço ideal em {payload.workspaceName}
            </h1>
            <p className="text-sm text-zinc-300">
              Navegue pelos pisos em visão 3D extrudada ou planta baixa 2D, filtre por área, status e segmento e envie
              seu interesse diretamente para nossa equipe comercial.
            </p>
            <div className="flex flex-wrap gap-2.5 pt-1 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 font-semibold text-emerald-200">
                <span className="h-2 w-2 rounded-full bg-emerald-400" /> {availableCount} disponíveis
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-3 py-1 font-semibold text-amber-200">
                <span className="h-2 w-2 rounded-full bg-amber-400" /> {reservedCount} reservadas
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-500/25 px-3 py-1 font-semibold text-zinc-200">
                <span className="h-2 w-2 rounded-full bg-zinc-400" /> {leasedCount} locadas
              </span>
            </div>
          </div>

          <div className="lg:col-span-6">
            {payload.heroVideoUrl ? (
              <div className="overflow-hidden rounded-2xl border border-white/15 bg-zinc-900 shadow-lg">
                <video
                  src={payload.heroVideoUrl}
                  controls
                  playsInline
                  preload="metadata"
                  className="aspect-video w-full object-cover"
                />
              </div>
            ) : (
              <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/25 bg-white/5 p-6 text-center">
                <Film className="h-8 w-8 text-zinc-400" />
                <p className="text-sm font-semibold text-zinc-200">[PREENCHER] Vídeo de Apresentação</p>
                <p className="max-w-sm text-xs text-zinc-400">
                  Configure a URL do vídeo institucional do empreendimento no painel administrativo de Mapa e Plantas.
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Mapa Interativo */}
      <main id="mapa-interativo" className="mx-auto max-w-7xl space-y-10 px-4 py-8 sm:px-6">
        <InteractiveMapLoader payload={payload} />

        {/* Galeria de Renders */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900">
              <ImageIcon className="h-5 w-5 text-indigo-600" /> Galeria de Renders & Book
            </h2>
            {payload.isSample && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                [PREENCHER]
              </span>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {payload.renders.map((r, idx) => (
              <figure
                key={`${r.title}-${idx}`}
                className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xs"
              >
                {r.url ? (
                  <img src={r.url} alt={r.title} loading="lazy" className="h-48 w-full object-cover" />
                ) : (
                  <div className="flex h-48 flex-col items-center justify-center gap-1.5 bg-zinc-100 px-4 text-center text-zinc-500">
                    <ImageIcon className="h-6 w-6 text-zinc-400" />
                    <span className="text-xs font-semibold">{r.title}</span>
                  </div>
                )}
                <figcaption className="p-3.5">
                  <p className="text-xs font-semibold text-zinc-900">{r.title}</p>
                  {r.caption && <p className="mt-0.5 text-[11px] text-zinc-500">{r.caption}</p>}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-200 bg-white py-6 text-center text-xs text-zinc-500">
        {payload.workspaceName} • Vitrine Interativa de Locação • Disponibilidade sujeita à confirmação comercial
      </footer>
    </div>
  );
}
