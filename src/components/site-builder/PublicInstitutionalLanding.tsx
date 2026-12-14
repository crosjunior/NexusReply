"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  Award,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  HeartHandshake,
  Layers,
  MapPin,
  MessageCircle,
  Send,
  Sparkles,
  Zap,
} from "lucide-react";
import { buildAssistantLeadPayload } from "@/lib/site-builder/landing";
import type { PublicLandingPayload } from "@/lib/site-builder/public-landing";

export function PublicInstitutionalLanding({ payload }: { payload: PublicLandingPayload }) {
  const { sections } = payload;

  // Carrossel do hero
  const slides = sections.hero.slides.length > 0 ? sections.hero.slides : [];
  const [slideIdx, setSlideIdx] = useState(0);
  const activeSlide = slides[slideIdx] ?? slides[0];

  // Filtros Portfólio & Imóveis
  const [portfolioCategory, setPortfolioCategory] = useState("all");
  const [propertyType, setPropertyType] = useState("all");
  const [propertyStatus, setPropertyStatus] = useState("all");

  // Assistente em 3 etapas
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [asstSegment, setAsstSegment] = useState(sections.assistant.segments[0] ?? "");
  const [asstArea, setAsstArea] = useState(sections.assistant.areaOptions[0] ?? "");
  const [asstName, setAsstName] = useState("");
  const [asstPhone, setAsstPhone] = useState("");
  const [asstEmail, setAsstEmail] = useState("");
  const [asstLgpd, setAsstLgpd] = useState(true);
  const [asstBusy, setAsstBusy] = useState(false);
  const [asstFeedback, setAsstFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Formulário geral / terreno / carreiras
  const [activeFormKind, setActiveFormKind] = useState<"comercial" | "terreno" | "carreiras">("comercial");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactMsg, setContactMsg] = useState("");
  const [contactUnit, setContactUnit] = useState("");
  const [contactLgpd, setContactLgpd] = useState(true);
  const [contactBusy, setContactBusy] = useState(false);
  const [contactFeedback, setContactFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const portfolioCategories = useMemo(
    () => Array.from(new Set(sections.portfolio.items.map((i) => i.category).filter(Boolean))),
    [sections.portfolio.items],
  );
  const filteredPortfolio = useMemo(
    () =>
      sections.portfolio.items.filter(
        (i) => portfolioCategory === "all" || i.category === portfolioCategory,
      ),
    [sections.portfolio.items, portfolioCategory],
  );

  const propertyTypes = useMemo(
    () => Array.from(new Set(sections.properties.items.map((i) => i.type).filter(Boolean))),
    [sections.properties.items],
  );
  const filteredProperties = useMemo(
    () =>
      sections.properties.items.filter((i) => {
        if (propertyType !== "all" && i.type !== propertyType) return false;
        if (propertyStatus !== "all" && i.status !== propertyStatus) return false;
        return true;
      }),
    [sections.properties.items, propertyType, propertyStatus],
  );

  async function postLeadToPublicApi(body: Record<string, unknown>): Promise<{ ok: boolean; msg: string }> {
    if (!payload.publicKey) {
      return {
        ok: false,
        msg: "Chave pública de captação ainda não configurada neste workspace. Configure em Conexões para receber leads diretamente no funil.",
      };
    }
    try {
      const res = await fetch("/api/public/leads", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Workspace-Key": payload.publicKey,
        },
        body: JSON.stringify({ ...body, publicKey: payload.publicKey }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        return { ok: false, msg: json.error || "Não foi possível enviar sua solicitação." };
      }
      return { ok: true, msg: "Solicitação recebida com sucesso! Nossa equipe entrará em contato em breve." };
    } catch {
      return { ok: false, msg: "Falha de rede ao enviar formulário. Tente novamente." };
    }
  }

  async function handleAssistantSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAsstFeedback(null);
    const built = buildAssistantLeadPayload({
      publicKey: payload.publicKey ?? undefined,
      name: asstName,
      phone: asstPhone,
      email: asstEmail,
      segment: asstSegment,
      desiredArea: asstArea,
      lgpdConsent: asstLgpd,
    });
    if (!built.ok) {
      setAsstFeedback({ ok: false, msg: built.error });
      return;
    }
    setAsstBusy(true);
    const result = await postLeadToPublicApi(built.payload);
    setAsstBusy(false);
    setAsstFeedback(result);
    if (result.ok) {
      setAsstName("");
      setAsstPhone("");
      setAsstEmail("");
    }
  }

  async function handleContactSubmit(e: React.FormEvent) {
    e.preventDefault();
    setContactFeedback(null);
    const prefix =
      activeFormKind === "terreno"
        ? "[Venda de Terreno] "
        : activeFormKind === "carreiras"
          ? "[Carreiras] "
          : "[Contato Comercial] ";

    setContactBusy(true);
    const result = await postLeadToPublicApi({
      name: contactName.trim(),
      phone: contactPhone.trim(),
      email: contactEmail.trim(),
      interest: `${prefix}${contactMsg.trim() || "Solicitação de atendimento"}`.slice(0, 200),
      unit: contactUnit.trim(),
      source: "landing",
      lgpdConsent: contactLgpd,
    });
    setContactBusy(false);
    setContactFeedback(result);
    if (result.ok) {
      setContactName("");
      setContactPhone("");
      setContactEmail("");
      setContactMsg("");
      setContactUnit("");
    }
  }

  const waClean = payload.whatsappNumber ? payload.whatsappNumber.replace(/\D/g, "") : "";

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      {/* Cabeçalho com menu âncora, portais e CTA comercial */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <a href="#topo" className="flex items-center gap-2.5">
            {sections.header.logoUrl ? (
              <img
                src={sections.header.logoUrl}
                alt={sections.header.brandName}
                className="h-9 max-w-[140px] object-contain"
              />
            ) : (
              <span
                className="flex h-9 w-9 items-center justify-center rounded-xl text-white"
                style={{ backgroundColor: payload.primaryColor }}
              >
                <Building2 className="h-4 w-4" />
              </span>
            )}
            <span className="text-sm font-extrabold tracking-tight text-zinc-900">
              {sections.header.brandName}
            </span>
          </a>

          <nav className="hidden items-center gap-5 text-xs font-medium text-zinc-600 lg:flex">
            {sections.featured.enabled && <a href="#destaque" className="hover:text-zinc-900">Destaque</a>}
            {sections.assistant.enabled && <a href="#assistente" className="hover:text-zinc-900">Assistente</a>}
            {sections.portfolio.enabled && <a href="#portfolio" className="hover:text-zinc-900">Portfólio</a>}
            {sections.properties.enabled && <a href="#imoveis" className="hover:text-zinc-900">Imóveis</a>}
            {sections.history.enabled && <a href="#historia" className="hover:text-zinc-900">História</a>}
            {sections.header.portalLinks.map((l, idx) => (
              <a
                key={idx}
                href={l.url}
                className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-900"
              >
                {l.label}
              </a>
            ))}
          </nav>

          <a
            href={sections.header.ctaHref || "#contato"}
            className="rounded-full px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:opacity-90"
            style={{ backgroundColor: payload.primaryColor }}
          >
            {sections.header.ctaLabel}
          </a>
        </div>
      </header>

      {payload.isExampleFallback && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs text-amber-900">
          <strong>[PREENCHER]</strong> — Landing institucional em modo demonstração. Personalize e publique em{" "}
          <code>/app/site-builder</code>.
        </div>
      )}

      {/* Abertura com carrossel + contadores */}
      <section id="topo" className="relative overflow-hidden bg-zinc-950 text-white">
        {activeSlide?.imageUrl && (
          <img
            src={activeSlide.imageUrl}
            alt={activeSlide.title}
            className="absolute inset-0 h-full w-full object-cover opacity-30"
          />
        )}
        <div className="relative mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:py-20">
          <div className="max-w-3xl space-y-4">
            <h1 className="text-3xl font-extrabold tracking-tight sm:text-5xl">
              {activeSlide?.title || sections.header.brandName}
            </h1>
            <p className="text-sm text-zinc-200 sm:text-base">{activeSlide?.subtitle}</p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <a
                href={activeSlide?.ctaHref || "#assistente"}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-xs font-bold text-zinc-900 transition hover:bg-zinc-100"
              >
                {activeSlide?.ctaLabel || "Começar agora"} <ArrowRight className="h-4 w-4" />
              </a>
              {slides.length > 1 && (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Slide anterior"
                    onClick={() => setSlideIdx((i) => (i - 1 + slides.length) % slides.length)}
                    className="rounded-lg border border-white/25 bg-white/10 p-2 hover:bg-white/20"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Próximo slide"
                    onClick={() => setSlideIdx((i) => (i + 1) % slides.length)}
                    className="rounded-lg border border-white/25 bg-white/10 p-2 hover:bg-white/20"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {sections.hero.stats.length > 0 && (
            <div className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {sections.hero.stats.map((st, idx) => (
                <div
                  key={idx}
                  className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-xs"
                >
                  <p className="text-xl font-extrabold text-white sm:text-2xl">{st.value}</p>
                  <p className="mt-0.5 text-xs text-zinc-300">{st.label}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <main className="mx-auto max-w-7xl space-y-16 px-4 py-12 sm:px-6">
        {/* Destaque do Empreendimento + Ficha Técnica + Arquitetura + Mapa 3D */}
        {sections.featured.enabled && (
          <section id="destaque" className="space-y-6">
            <div className="max-w-3xl space-y-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-3 py-1 text-[11px] font-bold text-indigo-700">
                <Sparkles className="h-3.5 w-3.5" /> {sections.featured.badge}
              </span>
              <h2 className="text-2xl font-extrabold text-zinc-900 sm:text-3xl">{sections.featured.title}</h2>
              <p className="text-sm text-zinc-600">{sections.featured.subtitle}</p>
            </div>

            {sections.featured.gallery.length > 0 && (
              <div className="grid gap-4 sm:grid-cols-3">
                {sections.featured.gallery.map((g, idx) => (
                  <figure
                    key={idx}
                    className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xs"
                  >
                    {g.url ? (
                      <img src={g.url} alt={g.title} loading="lazy" className="h-48 w-full object-cover" />
                    ) : (
                      <div className="flex h-48 items-center justify-center bg-zinc-100 px-4 text-center text-xs font-semibold text-zinc-500">
                        {g.title}
                      </div>
                    )}
                    <figcaption className="p-3 text-xs font-medium text-zinc-700">{g.title}</figcaption>
                  </figure>
                ))}
              </div>
            )}

            <div className="grid gap-6 lg:grid-cols-12">
              <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xs lg:col-span-5 space-y-4">
                <h3 className="text-base font-bold text-zinc-900">Ficha Técnica</h3>
                <dl className="grid grid-cols-2 gap-3">
                  {sections.featured.specs.map((s, idx) => (
                    <div key={idx} className="rounded-xl bg-zinc-50 p-3">
                      <dt className="text-[11px] text-zinc-500">{s.label}</dt>
                      <dd className="mt-0.5 text-sm font-bold text-zinc-900">{s.value}</dd>
                    </div>
                  ))}
                </dl>
                <div className="rounded-xl border border-zinc-100 bg-zinc-50 p-4 space-y-1">
                  <p className="text-xs font-bold text-zinc-900">{sections.featured.architectureTitle}</p>
                  <p className="text-xs text-zinc-600">{sections.featured.architectureNotes}</p>
                </div>
              </div>

              <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xs lg:col-span-7 space-y-4">
                <h3 className="text-base font-bold text-zinc-900">Por que abrir sua operação aqui</h3>
                <div className="grid gap-3 sm:grid-cols-3">
                  {sections.featured.highlights.map((h, idx) => (
                    <div key={idx} className="rounded-xl bg-zinc-50 p-3.5 space-y-1">
                      <p className="text-xs font-bold text-zinc-900">{h.title}</p>
                      <p className="text-xs text-zinc-600">{h.description}</p>
                    </div>
                  ))}
                </div>

                {/* Embed ou acesso direto ao Mapa 3D (P13) */}
                {sections.featured.mapSlug ? (
                  <div className="space-y-2 pt-2">
                    <div className="flex items-center justify-between">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-zinc-900">
                        <Layers className="h-4 w-4 text-indigo-600" /> Mapa 3D Interativo de Unidades
                      </p>
                      <a
                        href={`/mapa/${sections.featured.mapSlug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
                      >
                        Abrir em tela cheia <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                    <iframe
                      src={`/mapa/${sections.featured.mapSlug}`}
                      title="Mapa Interativo 3D"
                      loading="lazy"
                      className="h-[380px] w-full rounded-xl border border-zinc-200"
                    />
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50 p-4 text-xs text-zinc-600">
                    Configure o campo <code>mapSlug</code> no editor <code>/app/site-builder</code> para embutir aqui o
                    Mapa 3D interativo (<code>/mapa/[slug]</code>).
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Assistente em 3 Etapas -> POST /api/public/leads (source: "landing") */}
        {sections.assistant.enabled && (
          <section
            id="assistente"
            className="rounded-3xl border border-indigo-200 bg-gradient-to-br from-indigo-950 via-slate-900 to-zinc-900 p-6 text-white shadow-lg sm:p-10"
          >
            <div className="mx-auto max-w-3xl space-y-6">
              <div className="space-y-1 text-center">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-indigo-200">
                  Etapa {step} de 3
                </span>
                <h2 className="text-2xl font-extrabold sm:text-3xl">{sections.assistant.title}</h2>
                <p className="text-xs text-zinc-300 sm:text-sm">{sections.assistant.subtitle}</p>
              </div>

              {step === 1 && (
                <div className="space-y-4">
                  <p className="text-center text-xs font-semibold text-indigo-200">
                    1. Qual é o segmento da sua operação?
                  </p>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {sections.assistant.segments.map((seg) => (
                      <button
                        key={seg}
                        type="button"
                        onClick={() => {
                          setAsstSegment(seg);
                          setStep(2);
                        }}
                        className={`rounded-xl border px-4 py-3 text-left text-xs font-semibold transition ${
                          asstSegment === seg
                            ? "border-indigo-400 bg-indigo-500/30 text-white"
                            : "border-white/15 bg-white/5 text-zinc-200 hover:bg-white/15"
                        }`}
                      >
                        {seg}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-4">
                  <p className="text-center text-xs font-semibold text-indigo-200">
                    2. Qual área aproximada você procura? ({asstSegment})
                  </p>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    {sections.assistant.areaOptions.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          setAsstArea(opt);
                          setStep(3);
                        }}
                        className={`rounded-xl border px-4 py-3 text-center text-xs font-semibold transition ${
                          asstArea === opt
                            ? "border-indigo-400 bg-indigo-500/30 text-white"
                            : "border-white/15 bg-white/5 text-zinc-200 hover:bg-white/15"
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="text-xs text-zinc-300 underline hover:text-white"
                    >
                      Voltar para segmento
                    </button>
                  </div>
                </div>
              )}

              {step === 3 && (
                <form onSubmit={handleAssistantSubmit} className="space-y-3 rounded-2xl bg-white p-5 text-zinc-900">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600">
                    <span>
                      Perfil: <strong>{asstSegment}</strong> • <strong>{asstArea}</strong>
                    </span>
                    <button type="button" onClick={() => setStep(2)} className="text-indigo-600 hover:underline">
                      Alterar
                    </button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <input
                      required
                      minLength={2}
                      value={asstName}
                      onChange={(e) => setAsstName(e.target.value)}
                      placeholder="Seu nome completo *"
                      className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                    />
                    <input
                      required
                      minLength={8}
                      value={asstPhone}
                      onChange={(e) => setAsstPhone(e.target.value)}
                      placeholder="WhatsApp / Telefone *"
                      className="rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                    />
                  </div>
                  <input
                    type="email"
                    value={asstEmail}
                    onChange={(e) => setAsstEmail(e.target.value)}
                    placeholder="E-mail corporativo (opcional)"
                    className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                  />
                  <label className="flex items-start gap-2 text-[11px] text-zinc-600">
                    <input
                      type="checkbox"
                      required
                      checked={asstLgpd}
                      onChange={(e) => setAsstLgpd(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>Autorizo o contato comercial e o tratamento dos dados conforme a LGPD.</span>
                  </label>

                  {asstFeedback && (
                    <div
                      className={`flex items-start gap-2 rounded-xl p-3 text-xs ${
                        asstFeedback.ok ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"
                      }`}
                    >
                      {asstFeedback.ok && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
                      <span>{asstFeedback.msg}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={asstBusy}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {asstBusy ? "Enviando..." : "Receber opções compatíveis"}
                  </button>
                </form>
              )}
            </div>
          </section>
        )}

        {/* Faixa de Marcas & Ecossistema */}
        {sections.brands.enabled && sections.brands.items.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-xl font-extrabold text-zinc-900">{sections.brands.title}</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {sections.brands.items.map((b, idx) => (
                <div
                  key={idx}
                  className="flex flex-col items-center justify-center rounded-2xl border border-zinc-200 bg-white p-4 text-center shadow-2xs"
                >
                  {b.logoUrl ? (
                    <img src={b.logoUrl} alt={b.name} loading="lazy" className="mb-2 h-10 object-contain" />
                  ) : (
                    <Building2 className="mb-2 h-6 w-6 text-zinc-400" />
                  )}
                  <p className="text-xs font-bold text-zinc-900">{b.name}</p>
                  {b.category && <p className="text-[11px] text-zinc-500">{b.category}</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Portfólio & Incorporações com filtro */}
        {sections.portfolio.enabled && (
          <section id="portfolio" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-extrabold text-zinc-900">{sections.portfolio.title}</h2>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setPortfolioCategory("all")}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    portfolioCategory === "all" ? "bg-zinc-900 text-white" : "bg-white text-zinc-600 border border-zinc-200"
                  }`}
                >
                  Todos
                </button>
                {portfolioCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setPortfolioCategory(cat)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      portfolioCategory === cat ? "bg-zinc-900 text-white" : "bg-white text-zinc-600 border border-zinc-200"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredPortfolio.map((item) => (
                <article
                  key={item.id}
                  className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xs"
                >
                  {item.imageUrl ? (
                    <img src={item.imageUrl} alt={item.name} loading="lazy" className="h-44 w-full object-cover" />
                  ) : (
                    <div className="flex h-36 items-center justify-center bg-zinc-100 text-xs text-zinc-400">
                      <Compass className="h-6 w-6" />
                    </div>
                  )}
                  <div className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="rounded bg-zinc-100 px-2 py-0.5 font-semibold text-zinc-700">
                        {item.category}
                      </span>
                      <span className="font-semibold text-indigo-700">{item.status}</span>
                    </div>
                    <h3 className="text-sm font-bold text-zinc-900">{item.name}</h3>
                    {item.location && (
                      <p className="flex items-center gap-1 text-[11px] text-zinc-500">
                        <MapPin className="h-3 w-3" /> {item.location}
                      </p>
                    )}
                    {item.summary && <p className="text-xs text-zinc-600">{item.summary}</p>}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* Built to Suit */}
        {sections.builtToSuit.enabled && (
          <section className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-2xs sm:p-8">
            <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
              <div className="space-y-2 lg:col-span-7">
                <h2 className="text-xl font-extrabold text-zinc-900">{sections.builtToSuit.title}</h2>
                <p className="text-sm text-zinc-600">{sections.builtToSuit.description}</p>
              </div>
              <ul className="space-y-2 text-xs text-zinc-700 lg:col-span-5">
                {sections.builtToSuit.bullets.map((b, idx) => (
                  <li key={idx} className="flex items-start gap-2 rounded-xl bg-zinc-50 p-3">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {/* Imóveis Disponíveis com filtros */}
        {sections.properties.enabled && (
          <section id="imoveis" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-extrabold text-zinc-900">{sections.properties.title}</h2>
              <div className="flex flex-wrap gap-2">
                <select
                  value={propertyType}
                  onChange={(e) => setPropertyType(e.target.value)}
                  className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="all">Todos os tipos</option>
                  {propertyTypes.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <select
                  value={propertyStatus}
                  onChange={(e) => setPropertyStatus(e.target.value)}
                  className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="all">Todos os status</option>
                  <option value="Disponível">Disponível</option>
                  <option value="Reservado">Reservado</option>
                </select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredProperties.map((prop) => (
                <article
                  key={prop.id}
                  className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="rounded bg-zinc-100 px-2 py-0.5 font-semibold text-zinc-700">{prop.type}</span>
                      <span className="font-semibold text-emerald-700">{prop.status}</span>
                    </div>
                    <h3 className="text-sm font-bold text-zinc-900">{prop.title}</h3>
                    <p className="text-xs text-zinc-500">
                      {[prop.area_m2, prop.location].filter(Boolean).join(" • ")}
                    </p>
                    {prop.summary && <p className="text-xs text-zinc-600">{prop.summary}</p>}
                  </div>
                  <a
                    href="#contato"
                    onClick={() => {
                      setActiveFormKind("comercial");
                      setContactUnit(prop.title);
                      setContactMsg(`Tenho interesse no imóvel: ${prop.title}`);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    Solicitar informações <ArrowRight className="h-3.5 w-3.5" />
                  </a>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* Serviços & Energia */}
        {sections.services.enabled && sections.services.items.length > 0 && (
          <section className="space-y-4">
            <h2 className="flex items-center gap-2 text-xl font-extrabold text-zinc-900">
              <Zap className="h-5 w-5 text-indigo-600" /> {sections.services.title}
            </h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {sections.services.items.map((srv, idx) => (
                <div key={idx} className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-1.5">
                  <h3 className="text-sm font-bold text-zinc-900">{srv.title}</h3>
                  <p className="text-xs text-zinc-600">{srv.description}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* História, Cultura, ESG & Reconhecimentos */}
        {sections.history.enabled && (
          <section id="historia" className="grid gap-6 lg:grid-cols-12">
            <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xs lg:col-span-7 space-y-4">
              <h2 className="text-xl font-extrabold text-zinc-900">{sections.history.title}</h2>
              <p className="text-sm text-zinc-600">{sections.history.narrative}</p>
              <div className="grid gap-3 sm:grid-cols-3">
                {sections.history.pillars.map((p, idx) => (
                  <div key={idx} className="rounded-xl bg-zinc-50 p-3">
                    <p className="text-xs font-bold text-zinc-900">{p.title}</p>
                    <p className="mt-0.5 text-[11px] text-zinc-600">{p.description}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xs lg:col-span-5 space-y-4">
              <div className="space-y-1.5">
                <h3 className="flex items-center gap-1.5 text-base font-bold text-zinc-900">
                  <HeartHandshake className="h-4 w-4 text-emerald-600" /> {sections.history.esgTitle}
                </h3>
                <p className="text-xs text-zinc-600">{sections.history.esgDescription}</p>
              </div>
              {sections.history.recognitions.length > 0 && (
                <div className="space-y-2 border-t border-zinc-100 pt-3">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-zinc-900">
                    <Award className="h-4 w-4 text-amber-500" /> Reconhecimentos
                  </p>
                  <ul className="space-y-1 text-xs text-zinc-600">
                    {sections.history.recognitions.map((r, idx) => (
                      <li key={idx}>• {r}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Formulários: Contato Comercial, Venda seu Terreno e Carreiras -> POST /api/public/leads */}
        <section id="contato" className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-2xs sm:p-8">
          <div className="mx-auto max-w-3xl space-y-5">
            <div className="flex flex-wrap justify-center gap-2">
              {(
                [
                  { id: "comercial", label: sections.forms.contactTitle },
                  { id: "terreno", label: sections.forms.landSaleTitle },
                  { id: "carreiras", label: sections.forms.careersTitle },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveFormKind(tab.id);
                    setContactFeedback(null);
                  }}
                  className={`rounded-full px-4 py-2 text-xs font-semibold transition ${
                    activeFormKind === tab.id
                      ? "bg-zinc-900 text-white"
                      : "border border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <p className="text-center text-xs text-zinc-500">
              {activeFormKind === "comercial"
                ? sections.forms.contactDescription
                : activeFormKind === "terreno"
                  ? sections.forms.landSaleDescription
                  : sections.forms.careersDescription}
            </p>

            <form onSubmit={handleContactSubmit} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  required
                  minLength={2}
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Nome completo *"
                  className="rounded-xl border border-zinc-200 px-3 py-2.5 text-xs"
                />
                <input
                  required
                  minLength={8}
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="WhatsApp / Telefone *"
                  className="rounded-xl border border-zinc-200 px-3 py-2.5 text-xs"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="E-mail"
                  className="rounded-xl border border-zinc-200 px-3 py-2.5 text-xs"
                />
                <input
                  value={contactUnit}
                  onChange={(e) => setContactUnit(e.target.value)}
                  placeholder="Unidade / Referência (opcional)"
                  className="rounded-xl border border-zinc-200 px-3 py-2.5 text-xs"
                />
              </div>
              <textarea
                required
                rows={3}
                value={contactMsg}
                onChange={(e) => setContactMsg(e.target.value)}
                placeholder="Conte brevemente sua necessidade *"
                className="w-full rounded-xl border border-zinc-200 px-3 py-2.5 text-xs"
              />
              <label className="flex items-start gap-2 text-[11px] text-zinc-600">
                <input
                  type="checkbox"
                  required
                  checked={contactLgpd}
                  onChange={(e) => setContactLgpd(e.target.checked)}
                  className="mt-0.5"
                />
                <span>Concordo com o tratamento dos meus dados pessoais conforme a LGPD para fins de atendimento.</span>
              </label>

              {contactFeedback && (
                <div
                  className={`rounded-xl p-3 text-xs ${
                    contactFeedback.ok ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"
                  }`}
                >
                  {contactFeedback.msg}
                </div>
              )}

              <button
                type="submit"
                disabled={contactBusy}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
                style={{ backgroundColor: payload.primaryColor }}
              >
                <Send className="h-3.5 w-3.5" />
                {contactBusy ? "Enviando..." : "Enviar solicitação"}
              </button>
            </form>
          </div>
        </section>
      </main>

      {/* Rodapé */}
      <footer className="border-t border-zinc-200 bg-white py-8 text-xs text-zinc-500">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 text-center sm:flex-row sm:px-6 sm:text-left">
          <div>
            <p className="font-bold text-zinc-900">{sections.footer.companyLegalName}</p>
            <p>{sections.footer.address}</p>
          </div>
          <div>
            <p>{sections.footer.phone} • {sections.footer.email}</p>
            <p>{sections.footer.copyright}</p>
          </div>
        </div>
      </footer>

      {/* Botão fixo CTA */}
      <div className="fixed bottom-4 right-4 z-40 flex items-center gap-2">
        {waClean && (
          <a
            href={`https://wa.me/${waClean}?text=${encodeURIComponent(
              `Olá! Vim pela landing institucional de ${payload.workspaceName} e gostaria de falar com o comercial.`,
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Falar no WhatsApp"
            className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-lg transition hover:bg-emerald-700"
          >
            <MessageCircle className="h-4 w-4" /> WhatsApp
          </a>
        )}
        <a
          href="#assistente"
          className="inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-bold text-white shadow-lg transition hover:opacity-95"
          style={{ backgroundColor: payload.primaryColor }}
        >
          {sections.header.floatingCtaLabel}
        </a>
      </div>
    </div>
  );
}
