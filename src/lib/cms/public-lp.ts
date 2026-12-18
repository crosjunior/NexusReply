import { admin } from "../supabase/admin";
import { getSaoPauloDateParts, findSpecialHourForDate } from "./dates";
import type {
  AgendaEventoRow,
  CampanhaOfertaRow,
  DiretorioItemRow,
  EmpreendimentoRow,
  HorarioEspecialItem,
  LpBannerRow,
  LpBlocoRow,
  ProgramacaoDinamicaRow,
} from "./types";

export interface SponsorshipFields {
  patrocinado: boolean;
  patrocinio_inicio: string | null;
  patrocinio_fim: string | null;
  ordem_patrocinio: number;
  patrocinio_ativo: boolean;
}

export type SponsoredBannerRow = LpBannerRow & SponsorshipFields;
export type SponsoredDiretorioItemRow = DiretorioItemRow & SponsorshipFields;
export type SponsoredAgendaEventoRow = AgendaEventoRow & SponsorshipFields;

/**
 * Extrai a raiz normalizada de um slug de empreendimento removendo prefixo/sufixo
 * genérico `shopping` para suportar aliases canônicos sem hardcode de tenant.
 */
function extractSlugCore(cleanSlug: string): string {
  if (cleanSlug.startsWith("shopping-") && cleanSlug.length > 9) {
    return cleanSlug.slice(9);
  }
  if (cleanSlug.endsWith("-shopping") && cleanSlug.length > 9) {
    return cleanSlug.slice(0, -9);
  }
  if (cleanSlug.startsWith("shopping") && cleanSlug.length > 8) {
    return cleanSlug.slice(8).replace(/^-+/, "");
  }
  if (cleanSlug.endsWith("shopping") && cleanSlug.length > 8) {
    return cleanSlug.slice(0, -8).replace(/-+$/, "");
  }
  return cleanSlug;
}

/** Retorna o slug normalizado (canônico) para o empreendimento informado. */
export function resolveCanonicalLpSlug(rawSlug: string): string {
  return (rawSlug || "").trim().toLowerCase();
}

/**
 * Retorna lista ordenada de candidatos (slug exato + variações canônicas com/sem
 * hífen e prefixo/sufixo `shopping`) para consulta multiempresa no banco.
 */
export function resolvePublicLpSlugCandidates(rawSlug: string): string[] {
  const clean = (rawSlug || "").trim().toLowerCase();
  if (!clean) return [];

  const compact = clean.replace(/[^a-z0-9]/g, "");
  const core = extractSlugCore(clean);
  const coreCompact = core.replace(/[^a-z0-9]/g, "");

  const list = [
    clean,
    compact,
    core,
    coreCompact,
    `${core}-shopping`,
    `shopping-${core}`,
    `${core}shopping`,
    `shopping${core}`,
    `${coreCompact}-shopping`,
    `shopping-${coreCompact}`,
    `${coreCompact}shopping`,
    `shopping${coreCompact}`,
  ].filter(Boolean);

  return [...new Set(list)];
}

function isSponsorshipActive(
  row: {
    patrocinado?: boolean | null;
    patrocinio_inicio?: string | null;
    patrocinio_fim?: string | null;
  },
  todayIso: string,
): boolean {
  if (!row.patrocinado) return false;
  if (row.patrocinio_inicio && row.patrocinio_inicio > todayIso) return false;
  if (row.patrocinio_fim && row.patrocinio_fim < todayIso) return false;
  return true;
}

function attachSponsorship<T extends Record<string, unknown>>(
  row: T,
  todayIso: string,
): T & SponsorshipFields {
  const patrocinado = Boolean(row.patrocinado);
  const patrocinio_inicio =
    typeof row.patrocinio_inicio === "string" ? row.patrocinio_inicio : null;
  const patrocinio_fim = typeof row.patrocinio_fim === "string" ? row.patrocinio_fim : null;
  const ordem_patrocinio =
    typeof row.ordem_patrocinio === "number" && Number.isFinite(row.ordem_patrocinio)
      ? row.ordem_patrocinio
      : 100;
  return {
    ...row,
    patrocinado,
    patrocinio_inicio,
    patrocinio_fim,
    ordem_patrocinio,
    patrocinio_ativo: isSponsorshipActive(
      { patrocinado, patrocinio_inicio, patrocinio_fim },
      todayIso,
    ),
  };
}

function sortWithActiveSponsorshipFirst<T extends SponsorshipFields>(rows: T[]): T[] {
  return rows
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      if (a.item.patrocinio_ativo !== b.item.patrocinio_ativo) {
        return a.item.patrocinio_ativo ? -1 : 1;
      }
      if (a.item.patrocinio_ativo && b.item.patrocinio_ativo) {
        if (a.item.ordem_patrocinio !== b.item.ordem_patrocinio) {
          return a.item.ordem_patrocinio - b.item.ordem_patrocinio;
        }
      }
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

export interface PublicLpPayload {
  empreendimento: {
    id: string;
    nome: string;
    apelidos_unidade: string[];
    slug: string;
    canonical_slug: string;
    tipo_negocio: string;
    seo_indexavel: boolean;
    identidade_lp: EmpreendimentoRow["identidade_lp"];
    contatos: EmpreendimentoRow["contatos"];
    horarios_padrao: EmpreendimentoRow["horarios_padrao"];
    horarios_especiais: EmpreendimentoRow["horarios_especiais"];
    horario_especial_hoje: HorarioEspecialItem | null;
    estacionamento_e_acesso: string | null;
    servicos_e_facilidades: string[];
    links_fallback: EmpreendimentoRow["links_fallback"];
    cache_version: number;
    atualizado_em: string;
  };
  banners: {
    hero_carrossel: SponsoredBannerRow[];
    banner_meio: SponsoredBannerRow[];
    carrossel_destaques: SponsoredBannerRow[];
  };
  blocos: LpBlocoRow[];
  diretorio: SponsoredDiretorioItemRow[];
  eventos: SponsoredAgendaEventoRow[];
  campanhas: CampanhaOfertaRow[];
  programacao: ProgramacaoDinamicaRow[];
  meta: {
    data_referencia_sp: string;
    programacao_disponivel: boolean;
    fallback_programacao_url: string | null;
    seo_indexavel: boolean;
  };
}

/**
 * Carrega todos os dados públicos de uma Landing Page diretamente das coleções do CMS,
 * filtrando vigências pela data atual de Brasília (America/Sao_Paulo).
 */
export async function getPublicLpPayload(slug: string): Promise<PublicLpPayload | null> {
  const candidates = resolvePublicLpSlugCandidates(slug);
  if (candidates.length === 0) return null;

  const db = admin();
  const { data: empRows, error } = await db
    .from("empreendimentos")
    .select("*")
    .in("slug", candidates)
    .eq("ativo", true);

  if (error || !empRows || empRows.length === 0) return null;

  const empData =
    candidates
      .map((cand) => empRows.find((r) => String(r.slug).toLowerCase() === cand))
      .find(Boolean) ?? empRows[0];

  const emp = empData as EmpreendimentoRow & { seo_indexavel?: boolean | null };
  const { todayIso } = getSaoPauloDateParts();

  const [bannersRes, blocosRes, dirRes, evtRes, campRes, progRes, cmsSiteRes] = await Promise.all([
    db
      .from("lp_banners_carrossel")
      .select("*")
      .eq("empreendimento_id", emp.id)
      .eq("ativo", true)
      .order("ordem", { ascending: true }),
    db
      .from("lp_blocos_conteudo")
      .select("*")
      .eq("empreendimento_id", emp.id)
      .eq("ativo", true)
      .order("ordem", { ascending: true }),
    db
      .from("diretorio_itens")
      .select("*")
      .eq("empreendimento_id", emp.id)
      .eq("ativo", true)
      .order("destaque_lp", { ascending: false })
      .order("nome", { ascending: true }),
    db
      .from("agenda_eventos")
      .select("*")
      .eq("empreendimento_id", emp.id)
      .eq("ativo", true)
      .gte("data_fim", todayIso)
      .order("data_inicio", { ascending: true }),
    db
      .from("campanhas_ofertas")
      .select("*")
      .eq("empreendimento_id", emp.id)
      .eq("ativo", true)
      .gte("data_fim", todayIso)
      .order("data_inicio", { ascending: true }),
    db
      .from("programacao_dinamica")
      .select("*")
      .eq("empreendimento_id", emp.id)
      .eq("ativo", true)
      .gte("data_fim", todayIso)
      .order("data_inicio", { ascending: true }),
    db
      .from("cms_sites")
      .select("seo_indexavel, settings")
      .eq("empreendimento_id", emp.id)
      .limit(1)
      .maybeSingle(),
  ]);

  const activeBanners = sortWithActiveSponsorshipFirst(
    ((bannersRes.data ?? []) as Array<LpBannerRow & Record<string, unknown>>)
      .filter((b) => {
        if (b.data_inicio && b.data_inicio > todayIso) return false;
        if (b.data_fim && b.data_fim < todayIso) return false;
        return true;
      })
      .map((b) => attachSponsorship(b, todayIso)),
  );

  const diretorio = sortWithActiveSponsorshipFirst(
    ((dirRes.data ?? []) as Array<DiretorioItemRow & Record<string, unknown>>).map((item) =>
      attachSponsorship(item, todayIso),
    ),
  );

  const eventos = sortWithActiveSponsorshipFirst(
    ((evtRes.data ?? []) as Array<AgendaEventoRow & Record<string, unknown>>).map((evt) =>
      attachSponsorship(evt, todayIso),
    ),
  );

  const campanhas = (campRes.data ?? []) as CampanhaOfertaRow[];
  const programacao = (progRes.data ?? []) as ProgramacaoDinamicaRow[];
  const fallbackProgramacaoUrl =
    emp.links_fallback?.programacao_cinema ||
    emp.links_fallback?.programacao ||
    emp.links_fallback?.cinema ||
    emp.links_fallback?.site_oficial ||
    null;

  const cmsSiteSettings = (cmsSiteRes.data?.settings as Record<string, unknown> | null) ?? null;
  const seoIndexavel =
    typeof cmsSiteSettings?.seo_indexavel === "boolean"
      ? cmsSiteSettings.seo_indexavel
      : typeof (cmsSiteRes.data as { seo_indexavel?: unknown } | null)?.seo_indexavel === "boolean"
        ? Boolean((cmsSiteRes.data as { seo_indexavel?: boolean }).seo_indexavel)
        : Boolean(emp.seo_indexavel ?? false);

  return {
    empreendimento: {
      id: emp.id,
      nome: emp.nome,
      apelidos_unidade: emp.apelidos_unidade ?? [],
      slug: emp.slug,
      canonical_slug: resolveCanonicalLpSlug(emp.slug),
      tipo_negocio: emp.tipo_negocio,
      seo_indexavel: seoIndexavel,
      identidade_lp: emp.identidade_lp ?? {},
      contatos: emp.contatos ?? {},
      horarios_padrao: emp.horarios_padrao ?? [],
      horarios_especiais: emp.horarios_especiais ?? [],
      horario_especial_hoje: findSpecialHourForDate(emp.horarios_especiais, todayIso),
      estacionamento_e_acesso: emp.estacionamento_e_acesso,
      servicos_e_facilidades: emp.servicos_e_facilidades ?? [],
      links_fallback: emp.links_fallback ?? {},
      cache_version: Number(emp.cache_version ?? 0),
      atualizado_em: emp.atualizado_em,
    },
    banners: {
      hero_carrossel: activeBanners.filter((b) => b.local_exibicao === "hero_carrossel"),
      banner_meio: activeBanners.filter((b) => b.local_exibicao === "banner_meio"),
      carrossel_destaques: activeBanners.filter((b) => b.local_exibicao === "carrossel_destaques"),
    },
    blocos: (blocosRes.data ?? []) as LpBlocoRow[],
    diretorio,
    eventos,
    campanhas,
    programacao,
    meta: {
      data_referencia_sp: todayIso,
      programacao_disponivel: programacao.length > 0,
      fallback_programacao_url: fallbackProgramacaoUrl,
      seo_indexavel: seoIndexavel,
    },
  };
}
