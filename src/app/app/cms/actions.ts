"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { buildPublicStorageUrl } from "@/lib/supabase/storage-url";
import { invalidarCacheEmpreendimento } from "@/lib/cms/cache";
import { assertKnowledgeBaseCapacity, insertKnowledgeChunksOptimized } from "@/lib/cms/embeddings";
import { runCmsUnifiedAttendance, type AttendanceTelemetry } from "@/lib/cms/orchestrator";
import {
  assertCmsAdminGeral,
  assertEmpreendimentoAccess,
  getCmsSessionContext,
} from "@/lib/cms/permissions";
import { generateWebhookSecret } from "@/lib/cms/webhook-sync";
import { parseAndChunkContent } from "@/lib/knowledge/parser";
import type { ChatTurn } from "@/lib/ai/client";
import type {
  AgentePapel,
  BannerLocalExibicao,
  BlocoTipo,
  CmsInitialImportPayload,
  CmsPapel,
  ContatosEmpreendimento,
  HorarioEspecialItem,
  HorarioPadraoItem,
  IdentidadeLp,
  IntegracaoColecao,
  KnowledgeEscopo,
  LpLinkItem,
  LpMidiaItem,
  LpTopicoItem,
  ProgramacaoSessaoItem,
} from "@/lib/cms/types";

function slugify(text: string): string {
  return (text || "unidade")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || `unidade-${Date.now()}`;
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err || "Erro inesperado");
}

function revalidateCmsUnit(empId: string, slug?: string) {
  revalidatePath("/app/cms");
  revalidatePath(`/app/cms/${empId}`);
  if (slug) revalidatePath(`/lp/${slug}`);
}

// ---------------------------------------------------------------------------
// 1. Empreendimentos
// ---------------------------------------------------------------------------
export async function createEmpreendimentoAction(input: {
  nome: string;
  slug?: string;
  tipo_negocio?: string;
  apelidos_unidade?: string[];
  dominio_ou_rota_lp?: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    const ctx = await getCmsSessionContext();
    assertCmsAdminGeral(ctx);
    const nome = input.nome.trim();
    if (!nome) return { ok: false, error: "Nome do empreendimento é obrigatório." };

    const slug = slugify(input.slug?.trim() || nome);
    const db = admin();
    const { data, error } = await db
      .from("empreendimentos")
      .insert({
        workspace_id: ctx.workspaceId,
        nome,
        slug,
        tipo_negocio: input.tipo_negocio?.trim() || "unidade",
        apelidos_unidade: input.apelidos_unidade ?? [],
        dominio_ou_rota_lp: input.dominio_ou_rota_lp?.trim() || `/lp/${slug}`,
        ativo: true,
      })
      .select("id, slug")
      .single();

    if (error || !data) {
      return { ok: false, error: error?.message || "Falha ao criar empreendimento." };
    }

    await invalidarCacheEmpreendimento(data.id as string, ctx.workspaceId);
    revalidateCmsUnit(data.id as string, data.slug as string);
    return { ok: true, id: data.id as string };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function updateEmpreendimentoInfoAction(
  empreendimentoId: string,
  patch: {
    nome?: string;
    slug?: string;
    tipo_negocio?: string;
    apelidos_unidade?: string[];
    dominio_ou_rota_lp?: string | null;
    identidade_lp?: IdentidadeLp;
    contatos?: ContatosEmpreendimento;
    horarios_padrao?: HorarioPadraoItem[];
    horarios_especiais?: HorarioEspecialItem[];
    estacionamento_e_acesso?: string | null;
    servicos_e_facilidades?: string[];
    links_fallback?: Record<string, string | null>;
    base_conhecimento_padrao_id?: string | null;
    agente_customizado_id?: string | null;
    ativo?: boolean;
  },
): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);

    const payload: Record<string, unknown> = {
      atualizado_em: new Date().toISOString(),
    };
    if (patch.nome !== undefined) payload.nome = patch.nome.trim();
    if (patch.slug !== undefined) payload.slug = slugify(patch.slug);
    if (patch.tipo_negocio !== undefined) payload.tipo_negocio = patch.tipo_negocio.trim() || "unidade";
    if (patch.apelidos_unidade !== undefined) payload.apelidos_unidade = patch.apelidos_unidade;
    if (patch.dominio_ou_rota_lp !== undefined) payload.dominio_ou_rota_lp = patch.dominio_ou_rota_lp;
    if (patch.identidade_lp !== undefined) payload.identidade_lp = patch.identidade_lp;
    if (patch.contatos !== undefined) payload.contatos = patch.contatos;
    if (patch.horarios_padrao !== undefined) payload.horarios_padrao = patch.horarios_padrao;
    if (patch.horarios_especiais !== undefined) payload.horarios_especiais = patch.horarios_especiais;
    if (patch.estacionamento_e_acesso !== undefined) payload.estacionamento_e_acesso = patch.estacionamento_e_acesso;
    if (patch.servicos_e_facilidades !== undefined) payload.servicos_e_facilidades = patch.servicos_e_facilidades;
    if (patch.links_fallback !== undefined) payload.links_fallback = patch.links_fallback;
    if (patch.base_conhecimento_padrao_id !== undefined) {
      payload.base_conhecimento_padrao_id = patch.base_conhecimento_padrao_id || null;
    }
    if (patch.agente_customizado_id !== undefined) {
      payload.agente_customizado_id = patch.agente_customizado_id || null;
    }
    if (patch.ativo !== undefined) payload.ativo = patch.ativo;

    const { error } = await admin()
      .from("empreendimentos")
      .update(payload)
      .eq("id", empreendimentoId)
      .eq("workspace_id", ctx.workspaceId);

    if (error) return { ok: false, error: error.message };

    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, (payload.slug as string | undefined) ?? unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function deleteEmpreendimentoAction(empreendimentoId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    assertCmsAdminGeral(ctx);
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);

    const { error } = await admin()
      .from("empreendimentos")
      .delete()
      .eq("id", empreendimentoId)
      .eq("workspace_id", ctx.workspaceId);

    if (error) return { ok: false, error: error.message };
    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

// ---------------------------------------------------------------------------
// 2. Upload de mídia do CMS (banners desktop/mobile, imagens)
// ---------------------------------------------------------------------------
export async function uploadCmsMediaAction(
  empreendimentoId: string,
  formData: FormData,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  try {
    const ctx = await getCmsSessionContext();
    await assertEmpreendimentoAccess(ctx, empreendimentoId);
    const file = formData.get("file") as File | null;
    if (!file || file.size === 0) return { ok: false, error: "Nenhum arquivo selecionado." };
    if (file.size > 10 * 1024 * 1024) return { ok: false, error: "Arquivo muito grande (máx. 10 MB)." };

    const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
    const safeExt = ["jpg", "jpeg", "png", "webp", "gif", "svg"].includes(ext) ? ext : "jpg";
    const path = `cms/${ctx.workspaceId}/${empreendimentoId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${safeExt}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const db = admin();

    const { error: upErr } = await db.storage
      .from("knowledge-media")
      .upload(path, bytes, { contentType: file.type || `image/${safeExt}`, upsert: false });

    if (upErr) return { ok: false, error: upErr.message };

    return { ok: true, url: buildPublicStorageUrl("knowledge-media", path) };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

// ---------------------------------------------------------------------------
// 3. Banners & Carrossel + Blocos de Conteúdo
// ---------------------------------------------------------------------------
export async function saveLpBannerAction(
  empreendimentoId: string,
  input: {
    id?: string;
    local_exibicao: BannerLocalExibicao;
    ordem: number;
    titulo?: string | null;
    subtitulo?: string | null;
    texto_apoio?: string | null;
    imagem_desktop_url?: string | null;
    imagem_mobile_url?: string | null;
    video_url?: string | null;
    cta_texto?: string | null;
    cta_url?: string | null;
    data_inicio?: string | null;
    data_fim?: string | null;
    visivel_para_agente: boolean;
    ativo: boolean;
  },
): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);

    const payload = {
      workspace_id: ctx.workspaceId,
      empreendimento_id: empreendimentoId,
      local_exibicao: input.local_exibicao,
      ordem: Number.isFinite(input.ordem) ? input.ordem : 0,
      titulo: input.titulo?.trim() || null,
      subtitulo: input.subtitulo?.trim() || null,
      texto_apoio: input.texto_apoio?.trim() || null,
      imagem_desktop_url: input.imagem_desktop_url?.trim() || null,
      imagem_mobile_url: input.imagem_mobile_url?.trim() || null,
      video_url: input.video_url?.trim() || null,
      cta_texto: input.cta_texto?.trim() || null,
      cta_url: input.cta_url?.trim() || null,
      data_inicio: input.data_inicio || null,
      data_fim: input.data_fim || null,
      visivel_para_agente: input.visivel_para_agente,
      ativo: input.ativo,
      atualizado_em: new Date().toISOString(),
    };

    const db = admin();
    const { error } = input.id
      ? await db.from("lp_banners_carrossel").update(payload).eq("id", input.id).eq("empreendimento_id", empreendimentoId)
      : await db.from("lp_banners_carrossel").insert(payload);

    if (error) return { ok: false, error: error.message };

    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function deleteLpBannerAction(empreendimentoId: string, id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    const { error } = await admin()
      .from("lp_banners_carrossel")
      .delete()
      .eq("id", id)
      .eq("empreendimento_id", empreendimentoId);
    if (error) return { ok: false, error: error.message };
    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function saveLpBlocoAction(
  empreendimentoId: string,
  input: {
    id?: string;
    secao_chave: string;
    ordem: number;
    tipo_bloco: BlocoTipo;
    titulo?: string | null;
    conteudo_texto?: string | null;
    topicos?: LpTopicoItem[];
    midias?: LpMidiaItem[];
    links?: LpLinkItem[];
    visivel_para_agente: boolean;
    ativo: boolean;
  },
): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    if (!input.secao_chave.trim()) return { ok: false, error: "Chave da seção obrigatória." };

    const payload = {
      workspace_id: ctx.workspaceId,
      empreendimento_id: empreendimentoId,
      secao_chave: slugify(input.secao_chave),
      ordem: Number.isFinite(input.ordem) ? input.ordem : 0,
      tipo_bloco: input.tipo_bloco,
      titulo: input.titulo?.trim() || null,
      conteudo_texto: input.conteudo_texto?.trim() || null,
      topicos: input.topicos ?? [],
      midias: input.midias ?? [],
      links: input.links ?? [],
      visivel_para_agente: input.visivel_para_agente,
      ativo: input.ativo,
      atualizado_em: new Date().toISOString(),
    };

    const db = admin();
    const { error } = input.id
      ? await db.from("lp_blocos_conteudo").update(payload).eq("id", input.id).eq("empreendimento_id", empreendimentoId)
      : await db.from("lp_blocos_conteudo").insert(payload);

    if (error) return { ok: false, error: error.message };

    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function deleteLpBlocoAction(empreendimentoId: string, id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    const { error } = await admin()
      .from("lp_blocos_conteudo")
      .delete()
      .eq("id", id)
      .eq("empreendimento_id", empreendimentoId);
    if (error) return { ok: false, error: error.message };
    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

// ---------------------------------------------------------------------------
// 4. Diretório
// ---------------------------------------------------------------------------
export async function saveDiretorioItemAction(
  empreendimentoId: string,
  input: {
    id?: string;
    nome: string;
    categoria?: string | null;
    subcategoria?: string | null;
    apelidos_busca: string[];
    palavras_chave: string[];
    localizacao?: string | null;
    descricao_curta?: string | null;
    horario_especifico?: string | null;
    telefone_whatsapp?: string | null;
    site_ou_instagram?: string | null;
    logo_url?: string | null;
    destaque_lp: boolean;
    ativo: boolean;
  },
): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    if (!input.nome.trim()) return { ok: false, error: "Nome do item é obrigatório." };

    const payload = {
      workspace_id: ctx.workspaceId,
      empreendimento_id: empreendimentoId,
      nome: input.nome.trim(),
      categoria: input.categoria?.trim() || null,
      subcategoria: input.subcategoria?.trim() || null,
      apelidos_busca: input.apelidos_busca,
      palavras_chave: input.palavras_chave,
      localizacao: input.localizacao?.trim() || null,
      descricao_curta: input.descricao_curta?.trim() || null,
      horario_especifico: input.horario_especifico?.trim() || null,
      telefone_whatsapp: input.telefone_whatsapp?.trim() || null,
      site_ou_instagram: input.site_ou_instagram?.trim() || null,
      logo_url: input.logo_url?.trim() || null,
      destaque_lp: input.destaque_lp,
      ativo: input.ativo,
      atualizado_em: new Date().toISOString(),
    };

    const db = admin();
    const { error } = input.id
      ? await db.from("diretorio_itens").update(payload).eq("id", input.id).eq("empreendimento_id", empreendimentoId)
      : await db.from("diretorio_itens").insert({ ...payload, origem_dados: "manual" });

    if (error) return { ok: false, error: error.message };

    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function toggleDiretorioItemAtivoAction(
  empreendimentoId: string,
  id: string,
  ativo: boolean,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    const { error } = await admin()
      .from("diretorio_itens")
      .update({ ativo, atualizado_em: new Date().toISOString() })
      .eq("id", id)
      .eq("empreendimento_id", empreendimentoId);
    if (error) return { ok: false, error: error.message };
    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function deleteDiretorioItemAction(empreendimentoId: string, id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    const { error } = await admin()
      .from("diretorio_itens")
      .delete()
      .eq("id", id)
      .eq("empreendimento_id", empreendimentoId);
    if (error) return { ok: false, error: error.message };
    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

// ---------------------------------------------------------------------------
// 5. Eventos & Campanhas
// ---------------------------------------------------------------------------
export async function saveAgendaEventoAction(
  empreendimentoId: string,
  input: {
    id?: string;
    titulo: string;
    categoria?: string | null;
    descricao_curta?: string | null;
    local_interno?: string | null;
    data_inicio: string;
    data_fim: string;
    horarios_texto?: string | null;
    gratuito: boolean;
    valor_ou_regra?: string | null;
    link_detalhes_ou_inscricao?: string | null;
    imagem_url?: string | null;
    video_url?: string | null;
    ativo: boolean;
  },
): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    if (!input.titulo.trim()) return { ok: false, error: "Título do evento é obrigatório." };
    if (!input.data_inicio || !input.data_fim) return { ok: false, error: "Datas de início e fim são obrigatórias." };
    if (input.data_fim < input.data_inicio) return { ok: false, error: "data_fim deve ser maior ou igual a data_inicio." };

    const payload = {
      workspace_id: ctx.workspaceId,
      empreendimento_id: empreendimentoId,
      titulo: input.titulo.trim(),
      categoria: input.categoria?.trim() || null,
      descricao_curta: input.descricao_curta?.trim() || null,
      local_interno: input.local_interno?.trim() || null,
      data_inicio: input.data_inicio,
      data_fim: input.data_fim,
      horarios_texto: input.horarios_texto?.trim() || null,
      gratuito: input.gratuito,
      valor_ou_regra: input.valor_ou_regra?.trim() || null,
      link_detalhes_ou_inscricao: input.link_detalhes_ou_inscricao?.trim() || null,
      imagem_url: input.imagem_url?.trim() || null,
      video_url: input.video_url?.trim() || null,
      ativo: input.ativo,
      atualizado_em: new Date().toISOString(),
    };

    const db = admin();
    const { error } = input.id
      ? await db.from("agenda_eventos").update(payload).eq("id", input.id).eq("empreendimento_id", empreendimentoId)
      : await db.from("agenda_eventos").insert({ ...payload, origem_dados: "manual" });

    if (error) return { ok: false, error: error.message };
    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function deleteAgendaEventoAction(empreendimentoId: string, id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    const { error } = await admin().from("agenda_eventos").delete().eq("id", id).eq("empreendimento_id", empreendimentoId);
    if (error) return { ok: false, error: error.message };
    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function saveCampanhaOfertaAction(
  empreendimentoId: string,
  input: {
    id?: string;
    titulo: string;
    item_relacionado_id?: string | null;
    descricao?: string | null;
    regras_principais?: string | null;
    data_inicio: string;
    data_fim: string;
    link_regulamento?: string | null;
    imagem_url?: string | null;
    ativo: boolean;
  },
): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    if (!input.titulo.trim()) return { ok: false, error: "Título da campanha é obrigatório." };
    if (!input.data_inicio || !input.data_fim) return { ok: false, error: "Datas de início e fim são obrigatórias." };
    if (input.data_fim < input.data_inicio) return { ok: false, error: "data_fim deve ser maior ou igual a data_inicio." };

    const payload = {
      workspace_id: ctx.workspaceId,
      empreendimento_id: empreendimentoId,
      titulo: input.titulo.trim(),
      item_relacionado_id: input.item_relacionado_id || null,
      descricao: input.descricao?.trim() || null,
      regras_principais: input.regras_principais?.trim() || null,
      data_inicio: input.data_inicio,
      data_fim: input.data_fim,
      link_regulamento: input.link_regulamento?.trim() || null,
      imagem_url: input.imagem_url?.trim() || null,
      ativo: input.ativo,
      atualizado_em: new Date().toISOString(),
    };

    const db = admin();
    const { error } = input.id
      ? await db.from("campanhas_ofertas").update(payload).eq("id", input.id).eq("empreendimento_id", empreendimentoId)
      : await db.from("campanhas_ofertas").insert({ ...payload, origem_dados: "manual" });

    if (error) return { ok: false, error: error.message };
    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function deleteCampanhaOfertaAction(empreendimentoId: string, id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    const { error } = await admin().from("campanhas_ofertas").delete().eq("id", id).eq("empreendimento_id", empreendimentoId);
    if (error) return { ok: false, error: error.message };
    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

// ---------------------------------------------------------------------------
// 6. Programação Dinâmica & Webhooks
// ---------------------------------------------------------------------------
export async function saveProgramacaoDinamicaAction(
  empreendimentoId: string,
  input: {
    id?: string;
    tipo_programacao: string;
    titulo: string;
    categoria_genero?: string | null;
    classificacao?: string | null;
    descricao_curta?: string | null;
    horarios_sessoes: ProgramacaoSessaoItem[];
    link_externo?: string | null;
    imagem_url?: string | null;
    video_trailer_url?: string | null;
    data_inicio: string;
    data_fim: string;
    ativo: boolean;
  },
): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    if (!input.titulo.trim()) return { ok: false, error: "Título obrigatório." };
    if (!input.data_inicio || !input.data_fim) return { ok: false, error: "Datas obrigatórias." };
    if (input.data_fim < input.data_inicio) return { ok: false, error: "data_fim deve ser maior ou igual a data_inicio." };

    const payload = {
      workspace_id: ctx.workspaceId,
      empreendimento_id: empreendimentoId,
      tipo_programacao: input.tipo_programacao.trim() || "cinema",
      titulo: input.titulo.trim(),
      categoria_genero: input.categoria_genero?.trim() || null,
      classificacao: input.classificacao?.trim() || null,
      descricao_curta: input.descricao_curta?.trim() || null,
      horarios_sessoes: input.horarios_sessoes ?? [],
      link_externo: input.link_externo?.trim() || null,
      imagem_url: input.imagem_url?.trim() || null,
      video_trailer_url: input.video_trailer_url?.trim() || null,
      data_inicio: input.data_inicio,
      data_fim: input.data_fim,
      ativo: input.ativo,
      atualizado_em: new Date().toISOString(),
    };

    const db = admin();
    const { error } = input.id
      ? await db.from("programacao_dinamica").update(payload).eq("id", input.id).eq("empreendimento_id", empreendimentoId)
      : await db.from("programacao_dinamica").insert({ ...payload, origem_dados: "manual" });

    if (error) return { ok: false, error: error.message };
    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function deleteProgramacaoDinamicaAction(empreendimentoId: string, id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    const { error } = await admin().from("programacao_dinamica").delete().eq("id", id).eq("empreendimento_id", empreendimentoId);
    if (error) return { ok: false, error: error.message };
    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function createIntegracaoSyncAction(
  empreendimentoId: string,
  input: { nome: string; colecao_destino: IntegracaoColecao; modo?: "webhook_inbound" | "api_polling" },
): Promise<{ ok: true; id: string; plainSecret: string } | { ok: false; error: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    if (!input.nome.trim()) return { ok: false, error: "Nome da integração obrigatório." };

    const { secret, hash, prefix } = generateWebhookSecret();
    const { data, error } = await admin()
      .from("integracoes_sync")
      .insert({
        workspace_id: ctx.workspaceId,
        empreendimento_id: empreendimentoId,
        nome: input.nome.trim(),
        colecao_destino: input.colecao_destino,
        modo: input.modo ?? "webhook_inbound",
        webhook_secret_hash: hash,
        webhook_secret_prefixo: prefix,
        ativo: true,
      })
      .select("id")
      .single();

    if (error || !data) return { ok: false, error: error?.message || "Erro ao criar integração." };
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true, id: data.id as string, plainSecret: secret };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function rotateIntegracaoSecretAction(
  empreendimentoId: string,
  integracaoId: string,
): Promise<{ ok: true; plainSecret: string } | { ok: false; error: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    const { secret, hash, prefix } = generateWebhookSecret();

    const { error } = await admin()
      .from("integracoes_sync")
      .update({
        webhook_secret_hash: hash,
        webhook_secret_prefixo: prefix,
        atualizado_em: new Date().toISOString(),
      })
      .eq("id", integracaoId)
      .eq("empreendimento_id", empreendimentoId);

    if (error) return { ok: false, error: error.message };
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true, plainSecret: secret };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function deleteIntegracaoSyncAction(
  empreendimentoId: string,
  integracaoId: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    const { error } = await admin()
      .from("integracoes_sync")
      .delete()
      .eq("id", integracaoId)
      .eq("empreendimento_id", empreendimentoId);
    if (error) return { ok: false, error: error.message };
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

// ---------------------------------------------------------------------------
// 7. Bases de Conhecimento & Perfis de Agentes (1-5 bases / 30 docs)
// ---------------------------------------------------------------------------
export async function saveCmsKnowledgeScopeAction(
  empreendimentoId: string,
  input: { baseId: string; escopo: KnowledgeEscopo; vinculadaEmpId: string | null },
): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    const { error } = await admin()
      .from("knowledge_bases")
      .update({
        escopo: input.escopo,
        empreendimento_id: input.escopo === "global" ? null : input.vinculadaEmpId || empreendimentoId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.baseId)
      .eq("workspace_id", ctx.workspaceId);

    if (error) return { ok: false, error: error.message };
    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function saveCmsAgentProfileAction(
  empreendimentoId: string,
  input: {
    agentId: string;
    papel: AgentePapel;
    intencoes_atendidas: string[];
    knowledge_base_ids: string[];
    modelo_ia?: string | null;
  },
): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    const unit = await assertEmpreendimentoAccess(ctx, empreendimentoId);
    if (input.knowledge_base_ids.length > 5) {
      return { ok: false, error: "Cada agente pode ter no máximo 5 bases de conhecimento vinculadas." };
    }
    const { error } = await admin()
      .from("ai_agents")
      .update({
        papel: input.papel,
        intencoes_atendidas: input.intencoes_atendidas,
        knowledge_base_ids: input.knowledge_base_ids,
        modelo_ia: input.modelo_ia?.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.agentId)
      .eq("workspace_id", ctx.workspaceId);

    if (error) return { ok: false, error: error.message };
    await invalidarCacheEmpreendimento(empreendimentoId, ctx.workspaceId);
    revalidateCmsUnit(empreendimentoId, unit.slug);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

// ---------------------------------------------------------------------------
// 8. Importador JSON (Carga Inicial)
// ---------------------------------------------------------------------------
export async function importCmsJsonPayloadAction(input: {
  empreendimentoId?: string | null;
  jsonRaw: string;
}): Promise<{ ok: true; empreendimentoId: string; summary: Record<string, number> } | { ok: false; error: string }> {
  try {
    const ctx = await getCmsSessionContext();
    let parsed: CmsInitialImportPayload;
    try {
      parsed = JSON.parse(input.jsonRaw) as CmsInitialImportPayload;
    } catch {
      return { ok: false, error: "JSON inválido. Verifique a formatação." };
    }

    if (!parsed?.empreendimento?.nome?.trim()) {
      return { ok: false, error: "Campo empreendimento.nome é obrigatório no JSON." };
    }

    const db = admin();
    let empId = input.empreendimentoId || null;
    let empSlug = slugify(parsed.empreendimento.slug || parsed.empreendimento.nome);

    const empFields = {
      nome: parsed.empreendimento.nome.trim(),
      apelidos_unidade: parsed.empreendimento.apelidos_unidade ?? [],
      tipo_negocio: parsed.empreendimento.tipo_negocio || "unidade",
      contatos: parsed.empreendimento.contatos ?? {},
      horarios_padrao: parsed.empreendimento.horarios_padrao ?? [],
      horarios_especiais: parsed.empreendimento.horarios_especiais ?? [],
      estacionamento_e_acesso: parsed.empreendimento.estacionamento_e_acesso ?? null,
      servicos_e_facilidades: parsed.empreendimento.servicos_e_facilidades ?? [],
      links_fallback: parsed.empreendimento.links_fallback ?? {},
      atualizado_em: new Date().toISOString(),
    };

    if (empId) {
      const unit = await assertEmpreendimentoAccess(ctx, empId);
      empSlug = unit.slug;
      await db
        .from("empreendimentos")
        .update(empFields)
        .eq("id", empId)
        .eq("workspace_id", ctx.workspaceId);
    } else {
      assertCmsAdminGeral(ctx);
      const { data: created, error: createErr } = await db
        .from("empreendimentos")
        .insert({
          workspace_id: ctx.workspaceId,
          slug: empSlug,
          dominio_ou_rota_lp: `/lp/${empSlug}`,
          ativo: true,
          ...empFields,
        })
        .select("id, slug")
        .single();
      if (createErr || !created) {
        return { ok: false, error: createErr?.message || "Falha ao criar empreendimento pelo JSON." };
      }
      empId = created.id as string;
      empSlug = created.slug as string;
    }

    const summary = { diretorio: 0, eventos: 0, campanhas: 0, programacao: 0, blocos_faq: 0 };

    if (Array.isArray(parsed.diretorio_itens) && parsed.diretorio_itens.length > 0) {
      const rows = parsed.diretorio_itens
        .filter((d) => d?.nome?.trim())
        .map((d) => ({
          workspace_id: ctx.workspaceId,
          empreendimento_id: empId,
          nome: d.nome.trim(),
          categoria: d.categoria ?? null,
          subcategoria: d.subcategoria ?? null,
          apelidos_busca: d.apelidos_busca ?? [],
          palavras_chave: d.palavras_chave ?? [],
          localizacao: d.localizacao ?? null,
          descricao_curta: d.descricao_curta ?? null,
          horario_especifico: d.horario_especifico ?? null,
          telefone_whatsapp: d.telefone_whatsapp ?? null,
          site_ou_instagram: d.site_ou_instagram ?? null,
          logo_url: d.logo_url ?? null,
          destaque_lp: Boolean(d.destaque_lp),
          origem_dados: "importador",
          ativo: d.ativo !== false,
        }));
      if (rows.length > 0) {
        await db.from("diretorio_itens").insert(rows);
        summary.diretorio = rows.length;
      }
    }

    if (Array.isArray(parsed.agenda_eventos) && parsed.agenda_eventos.length > 0) {
      const rows = parsed.agenda_eventos
        .filter((e) => e?.titulo?.trim() && e.data_inicio && e.data_fim && e.data_fim >= e.data_inicio)
        .map((e) => ({
          workspace_id: ctx.workspaceId,
          empreendimento_id: empId,
          titulo: e.titulo.trim(),
          categoria: e.categoria ?? null,
          descricao_curta: e.descricao_curta ?? null,
          local_interno: e.local_interno ?? null,
          data_inicio: e.data_inicio,
          data_fim: e.data_fim,
          horarios_texto: e.horarios_texto ?? null,
          gratuito: e.gratuito !== false,
          valor_ou_regra: e.valor_ou_regra ?? null,
          link_detalhes_ou_inscricao: e.link_detalhes_ou_inscricao ?? null,
          imagem_url: e.imagem_url ?? null,
          video_url: e.video_url ?? null,
          origem_dados: "importador",
          ativo: e.ativo !== false,
        }));
      if (rows.length > 0) {
        await db.from("agenda_eventos").insert(rows);
        summary.eventos = rows.length;
      }
    }

    if (Array.isArray(parsed.campanhas_ofertas) && parsed.campanhas_ofertas.length > 0) {
      const rows = parsed.campanhas_ofertas
        .filter((c) => c?.titulo?.trim() && c.data_inicio && c.data_fim && c.data_fim >= c.data_inicio)
        .map((c) => ({
          workspace_id: ctx.workspaceId,
          empreendimento_id: empId,
          titulo: c.titulo.trim(),
          descricao: c.descricao ?? null,
          regras_principais: c.regras_principais ?? null,
          data_inicio: c.data_inicio,
          data_fim: c.data_fim,
          link_regulamento: c.link_regulamento ?? null,
          imagem_url: c.imagem_url ?? null,
          origem_dados: "importador",
          ativo: c.ativo !== false,
        }));
      if (rows.length > 0) {
        await db.from("campanhas_ofertas").insert(rows);
        summary.campanhas = rows.length;
      }
    }

    if (Array.isArray(parsed.programacao_dinamica) && parsed.programacao_dinamica.length > 0) {
      const rows = parsed.programacao_dinamica
        .filter((p) => p?.titulo?.trim() && p.data_inicio && p.data_fim && p.data_fim >= p.data_inicio)
        .map((p) => ({
          workspace_id: ctx.workspaceId,
          empreendimento_id: empId,
          tipo_programacao: p.tipo_programacao || "cinema",
          titulo: p.titulo.trim(),
          categoria_genero: p.categoria_genero ?? null,
          classificacao: p.classificacao ?? null,
          descricao_curta: p.descricao_curta ?? null,
          horarios_sessoes: p.horarios_sessoes ?? [],
          link_externo: p.link_externo ?? null,
          imagem_url: p.imagem_url ?? null,
          video_trailer_url: p.video_trailer_url ?? null,
          data_inicio: p.data_inicio,
          data_fim: p.data_fim,
          origem_dados: "importador",
          ativo: p.ativo !== false,
        }));
      if (rows.length > 0) {
        await db.from("programacao_dinamica").insert(rows);
        summary.programacao = rows.length;
      }
    }

    if (Array.isArray(parsed.base_conhecimento_blocos) && parsed.base_conhecimento_blocos.length > 0) {
      // Busca ou cria a base padrão da unidade
      const { data: unitRow } = await db
        .from("empreendimentos")
        .select("base_conhecimento_padrao_id")
        .eq("id", empId)
        .single();

      let baseId = unitRow?.base_conhecimento_padrao_id as string | null;
      if (!baseId) {
        const { data: newBase } = await db
          .from("knowledge_bases")
          .insert({
            workspace_id: ctx.workspaceId,
            name: `Base CMS — ${parsed.empreendimento.nome.trim()}`,
            category: "Unidade",
            objective: "FAQ e políticas específicas da unidade",
            escopo: "empreendimento",
            empreendimento_id: empId,
            max_documentos: 30,
          })
          .select("id")
          .single();
        if (newBase) {
          baseId = newBase.id as string;
          await db.from("empreendimentos").update({ base_conhecimento_padrao_id: baseId }).eq("id", empId);
        }
      }

      if (baseId) {
        for (const bloco of parsed.base_conhecimento_blocos.slice(0, 30)) {
          if (!bloco?.titulo_secao?.trim() || !bloco?.conteudo_markdown?.trim()) continue;
          const cap = await assertKnowledgeBaseCapacity(ctx.workspaceId, baseId, 1);
          if (!cap.ok) break;
          const parsedDoc = parseAndChunkContent(bloco.titulo_secao, "md", bloco.conteudo_markdown, {
            url: bloco.url_origem ?? undefined,
          });
          const { data: doc } = await db
            .from("knowledge_documents")
            .insert({
              workspace_id: ctx.workspaceId,
              knowledge_base_id: baseId,
              title: bloco.titulo_secao.trim(),
              source_type: "md",
              file_url: bloco.url_origem ?? null,
              file_size: bloco.conteudo_markdown.length,
              content_json: parsedDoc.contentJson,
              chunks_count: parsedDoc.chunks.length,
              status: "ready",
            })
            .select("id")
            .single();
          if (doc) {
            await insertKnowledgeChunksOptimized({
              workspaceId: ctx.workspaceId,
              baseId,
              documentId: doc.id as string,
              chunks: parsedDoc.chunks,
              perguntasTipicas: bloco.perguntas_tipicas ?? [],
              tags: bloco.tags ?? [],
            });
            summary.blocos_faq++;
          }
        }
      }
    }

    await invalidarCacheEmpreendimento(empId, ctx.workspaceId);
    revalidateCmsUnit(empId, empSlug);
    return { ok: true, empreendimentoId: empId, summary };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

// ---------------------------------------------------------------------------
// 9. Chat Embutido "Testar Agente desta Unidade"
// ---------------------------------------------------------------------------
export async function testUnitAgentChatAction(input: {
  empreendimentoId: string;
  message: string;
  history: ChatTurn[];
  forceAutoUnit?: boolean;
}): Promise<{ ok: true; reply: string; telemetry?: AttendanceTelemetry } | { ok: false; error: string }> {
  try {
    const ctx = await getCmsSessionContext();
    await assertEmpreendimentoAccess(ctx, input.empreendimentoId);
    const msg = input.message.trim();
    if (!msg) return { ok: false, error: "Digite uma mensagem para testar." };

    const res = await runCmsUnifiedAttendance({
      workspaceId: ctx.workspaceId,
      channel: "webchat",
      userMessage: msg,
      history: [...input.history, { role: "user", content: msg }],
      forceEmpreendimentoId: input.forceAutoUnit ? null : input.empreendimentoId,
      sessionEmpreendimentoId: input.forceAutoUnit ? null : input.empreendimentoId,
      simulacao: true,
    });

    if (!res.handled) {
      return { ok: false, error: "Empreendimento não pôde ser processado pelo orquestrador." };
    }
    return { ok: true, reply: res.reply, telemetry: res.telemetry };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

// ---------------------------------------------------------------------------
// 10. Usuários & Permissões do CMS (admin_geral)
// ---------------------------------------------------------------------------
export async function saveCmsMemberPermissionAction(input: {
  userId: string;
  cmsPapel: CmsPapel;
  empreendimentosPermitidos: string[];
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCmsSessionContext();
    assertCmsAdminGeral(ctx);

    const { error } = await admin()
      .from("workspace_members")
      .update({
        cms_papel: input.cmsPapel,
        empreendimentos_permitidos:
          input.cmsPapel === "admin_geral" ? [] : Array.from(new Set(input.empreendimentosPermitidos)),
        updated_at: new Date().toISOString(),
      })
      .eq("workspace_id", ctx.workspaceId)
      .eq("user_id", input.userId);

    if (error) return { ok: false, error: error.message };
    revalidatePath("/app/cms/usuarios");
    revalidatePath("/app/cms");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}
