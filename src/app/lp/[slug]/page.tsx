import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  Calendar,
  Clock,
  ExternalLink,
  Film,
  MapPin,
  MessageCircle,
  Phone,
  Sparkles,
  Tag,
  AlertCircle,
} from "lucide-react";
import { getPublicLpPayload } from "@/lib/cms/public-lp";
import { PublicLpDirectoryClient } from "@/components/cms/PublicLpDirectoryClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const data = await getPublicLpPayload(slug);
  if (!data) return { title: "Empreendimento não encontrado" };
  return {
    title: data.empreendimento.identidade_lp?.titulo_seo || data.empreendimento.nome,
    description:
      data.empreendimento.identidade_lp?.descricao_seo ||
      `Horários, lojas, eventos, campanhas e atendimento do ${data.empreendimento.nome}.`,
  };
}

export default async function PublicEmpreendimentoLpPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const data = await getPublicLpPayload(slug);
  if (!data) notFound();

  const { empreendimento: emp, banners, blocos, diretorio, eventos, campanhas, programacao, meta } = data;
  const heroMain = banners.hero_carrossel[0] ?? null;
  const heroTitle = emp.identidade_lp?.texto_hero || heroMain?.titulo || emp.nome;
  const heroSubtitle =
    emp.identidade_lp?.subtitulo_hero ||
    heroMain?.subtitulo ||
    emp.identidade_lp?.descricao_seo ||
    "Confira lojas, horários atualizados, eventos, campanhas e programação em tempo real.";
  const ctaPrimary = emp.identidade_lp?.cta_principal?.url
    ? emp.identidade_lp.cta_principal
    : heroMain?.cta_url
    ? { texto: heroMain.cta_texto || "Saiba mais", url: heroMain.cta_url }
    : null;

  const waHref = emp.contatos?.whatsapp
    ? `https://wa.me/${emp.contatos.whatsapp.replace(/\D/g, "")}`
    : null;

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            {emp.identidade_lp?.logo_url ? (
              <img
                src={emp.identidade_lp.logo_url}
                alt={emp.nome}
                className="h-9 max-w-[140px] object-contain"
              />
            ) : (
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-zinc-900 text-sm font-bold text-white">
                {emp.nome.slice(0, 2).toUpperCase()}
              </span>
            )}
            <div>
              <p className="text-sm font-bold text-zinc-900">{emp.nome}</p>
              <p className="text-[11px] text-zinc-500 capitalize">{emp.tipo_negocio.replace(/_/g, " ")}</p>
            </div>
          </div>

          <nav className="hidden items-center gap-5 text-xs font-medium text-zinc-600 md:flex">
            <a href="#horarios" className="hover:text-zinc-900">Horários</a>
            <a href="#diretorio" className="hover:text-zinc-900">Diretório</a>
            <a href="#eventos" className="hover:text-zinc-900">Eventos</a>
            <a href="#programacao" className="hover:text-zinc-900">Programação</a>
          </nav>

          {waHref && (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700"
            >
              <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
            </a>
          )}
        </div>
      </header>

      {/* Hero + Banners Hero Carrossel */}
      <section className="relative overflow-hidden bg-zinc-900 text-white">
        {heroMain?.imagem_desktop_url && (
          <img
            src={heroMain.imagem_desktop_url}
            alt={heroTitle}
            className="absolute inset-0 h-full w-full object-cover opacity-35"
          />
        )}
        <div className="relative mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
          {emp.horario_especial_hoje && (
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-amber-300/40 bg-amber-500/20 px-3 py-1 text-xs font-medium text-amber-100">
              <AlertCircle className="h-3.5 w-3.5" />
              Hoje ({emp.horario_especial_hoje.motivo}): {emp.horario_especial_hoje.horarios}
            </div>
          )}
          <h1 className="max-w-3xl text-3xl font-extrabold tracking-tight sm:text-5xl">
            {heroTitle}
          </h1>
          <p className="mt-4 max-w-2xl text-sm text-zinc-200 sm:text-base">{heroSubtitle}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            {ctaPrimary?.url && (
              <a
                href={ctaPrimary.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-zinc-900 transition hover:bg-zinc-100"
              >
                {ctaPrimary.texto || "Acessar"} <ExternalLink className="h-4 w-4" />
              </a>
            )}
            <a
              href="#diretorio"
              className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/20"
            >
              Explorar unidade
            </a>
          </div>

          {banners.hero_carrossel.length > 1 && (
            <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {banners.hero_carrossel.slice(1).map((b) => (
                <div key={b.id} className="rounded-xl border border-white/15 bg-white/10 p-4 backdrop-blur-xs">
                  {b.imagem_desktop_url && (
                    <img
                      src={b.imagem_desktop_url}
                      alt={b.titulo || "Banner"}
                      className="mb-3 h-32 w-full rounded-lg object-cover"
                    />
                  )}
                  <p className="text-sm font-semibold text-white">{b.titulo}</p>
                  {b.subtitulo && <p className="mt-1 text-xs text-zinc-200">{b.subtitulo}</p>}
                  {b.cta_url && (
                    <a
                      href={b.cta_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-amber-200 hover:underline"
                    >
                      {b.cta_texto || "Ver mais"} <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <main className="mx-auto max-w-6xl space-y-12 px-4 py-10 sm:px-6">
        {/* Horários & Informações */}
        <section id="horarios" className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xs lg:col-span-2">
            <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900">
              <Clock className="h-5 w-5 text-brand-600" /> Horários de Funcionamento
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {emp.horarios_padrao.length === 0 ? (
                <p className="text-xs text-zinc-500">Horários padrão não cadastrados.</p>
              ) : (
                emp.horarios_padrao.map((h, i) => (
                  <div key={i} className="rounded-xl border border-zinc-100 bg-zinc-50 p-3">
                    <p className="text-xs font-semibold text-zinc-900">{h.area}</p>
                    <p className="mt-0.5 text-xs text-zinc-600">{h.horarios}</p>
                  </div>
                ))
              )}
            </div>
            {emp.horarios_especiais.filter((h) => h.data >= meta.data_referencia_sp).length > 0 && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                <p className="text-xs font-semibold text-amber-900">Horários Especiais / Feriados</p>
                <ul className="mt-1 space-y-1 text-xs text-amber-800">
                  {emp.horarios_especiais
                    .filter((h) => h.data >= meta.data_referencia_sp)
                    .map((h, idx) => (
                      <li key={idx}>
                        <strong>{h.data}</strong> — {h.motivo}: {h.horarios}
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xs space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900">
              <MapPin className="h-5 w-5 text-brand-600" /> Localização & Contato
            </h2>
            {emp.contatos?.endereco_completo && (
              <p className="text-xs text-zinc-600">{emp.contatos.endereco_completo}</p>
            )}
            {emp.estacionamento_e_acesso && (
              <p className="rounded-lg bg-zinc-50 p-2.5 text-xs text-zinc-600">
                <strong>Estacionamento / Acesso:</strong> {emp.estacionamento_e_acesso}
              </p>
            )}
            <div className="space-y-1 text-xs text-zinc-600">
              {emp.contatos?.telefone && (
                <p className="flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-zinc-400" /> {emp.contatos.telefone}
                </p>
              )}
              {emp.contatos?.email && <p>E-mail: {emp.contatos.email}</p>}
              {emp.contatos?.sac_ou_administracao && <p>SAC: {emp.contatos.sac_ou_administracao}</p>}
            </div>
            {emp.contatos?.link_mapa && (
              <a
                href={emp.contatos.link_mapa}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary inline-flex w-full items-center justify-center gap-1.5 text-xs"
              >
                Ver no Mapa <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </section>

        {/* Banners Meio / Destaques */}
        {(banners.banner_meio.length > 0 || banners.carrossel_destaques.length > 0) && (
          <section className="space-y-4">
            <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900">
              <Sparkles className="h-5 w-5 text-brand-600" /> Destaques
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[...banners.banner_meio, ...banners.carrossel_destaques].map((b) => (
                <div key={b.id} className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xs">
                  {b.imagem_desktop_url && (
                    <img
                      src={b.imagem_desktop_url}
                      alt={b.titulo || "Destaque"}
                      className="h-44 w-full object-cover"
                    />
                  )}
                  <div className="p-4">
                    {b.titulo && <h3 className="font-semibold text-zinc-900">{b.titulo}</h3>}
                    {b.subtitulo && <p className="mt-1 text-xs text-zinc-600">{b.subtitulo}</p>}
                    {b.texto_apoio && <p className="mt-1 text-xs text-zinc-500">{b.texto_apoio}</p>}
                    {b.cta_url && (
                      <a
                        href={b.cta_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
                      >
                        {b.cta_texto || "Confira"} <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Programação Dinâmica (Cinema/Teatro) com fallback */}
        <section id="programacao" className="space-y-4">
          <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900">
            <Film className="h-5 w-5 text-brand-600" /> Programação
          </h2>
          {programacao.length > 0 ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {programacao.map((p) => (
                <article key={p.id} className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xs">
                  {p.imagem_url && (
                    <img src={p.imagem_url} alt={p.titulo} className="h-48 w-full object-cover" />
                  )}
                  <div className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded bg-zinc-100 px-2 py-0.5 text-[11px] font-semibold text-zinc-700 capitalize">
                        {p.tipo_programacao}
                      </span>
                      {p.classificacao && (
                        <span className="text-[11px] font-medium text-zinc-500">{p.classificacao}</span>
                      )}
                    </div>
                    <h3 className="font-bold text-zinc-900">{p.titulo}</h3>
                    {p.descricao_curta && <p className="text-xs text-zinc-600">{p.descricao_curta}</p>}
                    {Array.isArray(p.horarios_sessoes) && p.horarios_sessoes.length > 0 && (
                      <div className="space-y-1 pt-1">
                        {p.horarios_sessoes.map((s, idx) => (
                          <div key={idx} className="rounded-lg bg-zinc-50 px-2.5 py-1.5 text-[11px] text-zinc-700">
                            {[s.dia, s.hora, s.sala, s.formato, s.preco].filter(Boolean).join(" • ")}
                          </div>
                        ))}
                      </div>
                    )}
                    {p.link_externo && (
                      <a
                        href={p.link_externo}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 pt-1 text-xs font-semibold text-brand-600 hover:underline"
                      >
                        Ingressos / Detalhes <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-6 text-center">
              <p className="text-sm text-zinc-600">
                A grade de programação atualizada ainda não está carregada diretamente aqui.
              </p>
              {meta.fallback_programacao_url && (
                <a
                  href={meta.fallback_programacao_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary mt-3 inline-flex items-center gap-1.5 text-xs"
                >
                  Consultar Programação Oficial <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          )}
        </section>

        {/* Eventos & Campanhas */}
        {(eventos.length > 0 || campanhas.length > 0) && (
          <section id="eventos" className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-3">
              <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900">
                <Calendar className="h-5 w-5 text-brand-600" /> Eventos
              </h2>
              {eventos.length === 0 ? (
                <p className="text-xs text-zinc-500">Nenhum evento vigente no momento.</p>
              ) : (
                eventos.map((e) => (
                  <article key={e.id} className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span>{e.categoria || "Evento"}</span>
                      <span>
                        {e.data_inicio} a {e.data_fim}
                      </span>
                    </div>
                    <h3 className="font-bold text-zinc-900">{e.titulo}</h3>
                    {e.descricao_curta && <p className="text-xs text-zinc-600">{e.descricao_curta}</p>}
                    <p className="text-xs text-zinc-500">
                      {[e.local_interno, e.horarios_texto, e.gratuito ? "Gratuito" : e.valor_ou_regra]
                        .filter(Boolean)
                        .join(" • ")}
                    </p>
                    {e.link_detalhes_ou_inscricao && (
                      <a
                        href={e.link_detalhes_ou_inscricao}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
                      >
                        Mais informações <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </article>
                ))
              )}
            </div>

            <div className="space-y-3">
              <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900">
                <Tag className="h-5 w-5 text-brand-600" /> Campanhas & Ofertas
              </h2>
              {campanhas.length === 0 ? (
                <p className="text-xs text-zinc-500">Nenhuma campanha vigente no momento.</p>
              ) : (
                campanhas.map((c) => (
                  <article key={c.id} className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span>Campanha</span>
                      <span>
                        {c.data_inicio} a {c.data_fim}
                      </span>
                    </div>
                    <h3 className="font-bold text-zinc-900">{c.titulo}</h3>
                    {c.descricao && <p className="text-xs text-zinc-600">{c.descricao}</p>}
                    {c.regras_principais && (
                      <p className="rounded bg-zinc-50 p-2 text-[11px] text-zinc-600">{c.regras_principais}</p>
                    )}
                    {c.link_regulamento && (
                      <a
                        href={c.link_regulamento}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
                      >
                        Ver regulamento <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </article>
                ))
              )}
            </div>
          </section>
        )}

        {/* Diretório */}
        <section id="diretorio" className="space-y-4">
          <h2 className="text-lg font-bold text-zinc-900">Diretório da Unidade</h2>
          <PublicLpDirectoryClient items={diretorio} />
        </section>

        {/* Blocos Institucionais / Vídeos / Tópicos */}
        {blocos.length > 0 && (
          <section className="grid gap-6 md:grid-cols-2">
            {blocos.map((b) => (
              <div key={b.id} className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xs space-y-3">
                <h3 className="text-base font-bold text-zinc-900">{b.titulo || b.secao_chave}</h3>
                {b.conteudo_texto && (
                  <p className="whitespace-pre-line text-sm text-zinc-600">{b.conteudo_texto}</p>
                )}
                {Array.isArray(b.topicos) && b.topicos.length > 0 && (
                  <ul className="space-y-2">
                    {b.topicos.map((t, i) => (
                      <li key={i} className="rounded-xl bg-zinc-50 p-3">
                        <p className="text-xs font-semibold text-zinc-900">{t.titulo}</p>
                        {t.descricao && <p className="mt-0.5 text-xs text-zinc-600">{t.descricao}</p>}
                      </li>
                    ))}
                  </ul>
                )}
                {Array.isArray(b.links) && b.links.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {b.links.map((l, i) => (
                      <a
                        key={i}
                        href={l.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                      >
                        {l.rotulo} <ExternalLink className="h-3 w-3" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </section>
        )}
      </main>

      <footer className="border-t border-zinc-200 bg-white py-6 text-center text-xs text-zinc-500">
        {emp.nome} • Fonte única CMS & Atendimento IA • Referência Brasília ({meta.data_referencia_sp})
      </footer>
    </div>
  );
}
