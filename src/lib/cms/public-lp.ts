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

export interface PublicLpPayload {
  empreendimento: {
    id: string;
    nome: string;
    apelidos_unidade: string[];
    slug: string;
    tipo_negocio: string;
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
    hero_carrossel: LpBannerRow[];
    banner_meio: LpBannerRow[];
    carrossel_destaques: LpBannerRow[];
  };
  blocos: LpBlocoRow[];
  diretorio: DiretorioItemRow[];
  eventos: AgendaEventoRow[];
  campanhas: CampanhaOfertaRow[];
  programacao: ProgramacaoDinamicaRow[];
  meta: {
    data_referencia_sp: string;
    programacao_disponivel: boolean;
    fallback_programacao_url: string | null;
  };
}

/**
 * Carrega todos os dados públicos de uma Landing Page diretamente das coleções do CMS,
 * filtrando vigências pela data atual de Brasília (America/Sao_Paulo).
 */
export async function getPublicLpPayload(slug: string): Promise<PublicLpPayload | null> {
  const cleanSlug = (slug || "").trim().toLowerCase();
  if (!cleanSlug) return null;

  const db = admin();
  const { data: empData, error } = await db
    .from("empreendimentos")
    .select("*")
    .eq("slug", cleanSlug)
    .eq("ativo", true)
    .maybeSingle();

  if (error || !empData) return null;
  const emp = empData as EmpreendimentoRow;
  const { todayIso } = getSaoPauloDateParts();

  const [bannersRes, blocosRes, dirRes, evtRes, campRes, progRes] = await Promise.all([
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
  ]);

  const activeBanners = ((bannersRes.data ?? []) as LpBannerRow[]).filter((b) => {
    if (b.data_inicio && b.data_inicio > todayIso) return false;
    if (b.data_fim && b.data_fim < todayIso) return false;
    return true;
  });

  const eventos = (evtRes.data ?? []) as AgendaEventoRow[];
  const campanhas = (campRes.data ?? []) as CampanhaOfertaRow[];
  const programacao = (progRes.data ?? []) as ProgramacaoDinamicaRow[];
  const fallbackProgramacaoUrl =
    emp.links_fallback?.programacao_cinema ||
    emp.links_fallback?.programacao ||
    emp.links_fallback?.cinema ||
    emp.links_fallback?.site_oficial ||
    null;

  return {
    empreendimento: {
      id: emp.id,
      nome: emp.nome,
      apelidos_unidade: emp.apelidos_unidade ?? [],
      slug: emp.slug,
      tipo_negocio: emp.tipo_negocio,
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
    diretorio: (dirRes.data ?? []) as DiretorioItemRow[],
    eventos,
    campanhas,
    programacao,
    meta: {
      data_referencia_sp: todayIso,
      programacao_disponivel: programacao.length > 0,
      fallback_programacao_url: fallbackProgramacaoUrl,
    },
  };
}
