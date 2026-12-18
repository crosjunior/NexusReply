/**
 * Script idempotente para provisionar na plataforma unificada (Workspace Grupo Mendes):
 * - 4 empreendimentos (Praiamar Shopping, Brisamar Shopping, Shopping Villamar, Praiamar Corporate)
 * - Bases de conhecimento isoladas por unidade (<= 30 docs) + enriquecimento da base global
 * - Diretório rico, banners, blocos institucionais e campanhas vigentes com zero alucinação
 * - Time de agentes inteligentes: Sofia (Orquestradora v3 preservando v1/v2), 4 Concierges de Unidade
 *   e 2 Especialistas por Intenção (Comercial/Locação e Suporte/Chamados B2B)
 * - Fixação da Sofia como default_agent_id na conta WhatsApp Evolution ativa
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { parseAndChunkContent } from "../src/lib/knowledge/parser";

const WORKSPACE_ID = "466cff5e-cd5b-4283-a5b2-1663b120ecb3";
const SOFIA_AGENT_ID = "5ea3949f-6986-48b6-b700-12c203ca2c95";
const GLOBAL_KB_ID = "62ee3238-e1b5-44d5-994d-2a4eb4118106";
const LEGACY_BRISA_PRAIA_KB_ID = "3b517cff-55be-4181-8c54-1513bcc8257f";
const WA_ACCOUNT_ID = "8f6a0256-bf30-4c66-b3d3-52afccaf0ca2";
const VILLAMAR_HTML_PATH =
  "C:/Users/carlo/Downloads/FDC/FDC-GRUPO-MENDES/Agente-Comercial/shopping_villamar_3d_comercial_Final.html";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceKey) {
  throw new Error("Variáveis NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são obrigatórias.");
}

const db = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function sha256(text: string): string {
  return createHash("sha256").update(text.trim()).digest("hex");
}

interface VillamarStoreRaw {
  id: string;
  code: string;
  name: string;
  floor: number;
  area: string;
  dims?: string;
  status: "locada" | "disponivel";
  type: string;
  category: string;
  segment: string;
  desc?: string;
}

function loadVillamarStores(): VillamarStoreRaw[] {
  if (!fs.existsSync(VILLAMAR_HTML_PATH)) {
    console.warn("[seed] Arquivo HTML 3D do Villamar não encontrado:", VILLAMAR_HTML_PATH);
    return [];
  }
  const html = fs.readFileSync(VILLAMAR_HTML_PATH, "utf8");
  const match = html.match(/const STORES_DATA = (\[.*?\]);/);
  if (!match?.[1]) return [];
  return JSON.parse(match[1]) as VillamarStoreRaw[];
}

function buildKeywordsForSegment(name: string, segment: string, category: string): string[] {
  const s = `${name} ${segment} ${category}`.toLowerCase();
  const kws = new Set<string>([segment.toLowerCase(), category.toLowerCase()]);
  if (/farm|drog|saude|saúde/.test(s)) {
    ["farmacia", "remedio", "medicamento", "drogaria", "perfumaria"].forEach((k) => kws.add(k));
  }
  if (/otic|ótic/.test(s)) {
    ["oculos", "otica", "lente", "armacao"].forEach((k) => kws.add(k));
  }
  if (/cafe|café|bauducco|mate|donuts|sorvet|gelat|chiquinho/.test(s)) {
    ["cafe", "cafeteria", "doce", "lanche", "sobremesa"].forEach((k) => kws.add(k));
  }
  if (/burger|mcdonald|kfc|giraffas|mania|divino|madero|pizza|subway|estiva|gendai|haru|spoleto|nebuta|vivenda|montana/.test(s)) {
    ["restaurante", "comer", "alimentacao", "lanche", "almoco", "jantar"].forEach((k) => kws.add(k));
  }
  if (/moda|roupa|renner|riachuelo|sthill|lupo|hope|live|calcado|havaianas|sapat|calcinha/.test(s)) {
    ["moda", "roupa", "vestuario", "presente"].forEach((k) => kws.add(k));
  }
  if (/chocol|cacau|kopenhagen|dengo/.test(s)) {
    ["chocolate", "presente", "doceria"].forEach((k) => kws.add(k));
  }
  if (/cine|cinemark|roxy/.test(s)) {
    ["cinema", "filme", "ingresso", "sessao"].forEach((k) => kws.add(k));
  }
  if (/tim|claro|telef/.test(s)) {
    ["celular", "telefonia", "operadora", "chip"].forEach((k) => kws.add(k));
  }
  if (/beleza|sephora|natura|boticario|occitane|berenice|sobrancelha|unha|escova|barber|salon/.test(s)) {
    ["beleza", "cosmetico", "perfume", "cuidado"].forEach((k) => kws.add(k));
  }
  return Array.from(kws).filter(Boolean).slice(0, 8);
}

function buildAliasesForName(name: string): string[] {
  const n = name.toLowerCase();
  const out = new Set<string>();
  if (n.includes("mcdonald")) out.add("mc donalds"), out.add("macdonals"), out.add("mequi");
  if (n.includes("burger king")) out.add("bk"), out.add("burguer king");
  if (n.includes("drogaria são paulo")) out.add("dsp"), out.add("farmacia sao paulo");
  if (n.includes("lojas mel")) out.add("mel"), out.add("loja mel");
  if (n.includes("cacau show")) out.add("cacaushow");
  if (n.includes("chiquinho")) out.add("chiquinho sorvete");
  if (n.includes("cinemark")) out.add("cinema");
  if (n.includes("cine roxy")) out.add("roxy"), out.add("cinema");
  return Array.from(out);
}

async function upsertEmpreendimento(spec: {
  nome: string;
  slug: string;
  tipo_negocio: string;
  ordem: number;
  apelidos_unidade: string[];
  identidade_lp: Record<string, unknown>;
  contatos: Record<string, unknown>;
  horarios_padrao: Array<{ area: string; horarios: string }>;
  horarios_especiais: Array<{ data: string; motivo: string; horarios: string }>;
  estacionamento_e_acesso: string;
  servicos_e_facilidades: string[];
  links_fallback: Record<string, string | null>;
}): Promise<string> {
  const { data: existing } = await db
    .from("empreendimentos")
    .select("id")
    .eq("workspace_id", WORKSPACE_ID)
    .eq("slug", spec.slug)
    .maybeSingle();

  const payload = {
    workspace_id: WORKSPACE_ID,
    nome: spec.nome,
    slug: spec.slug,
    tipo_negocio: spec.tipo_negocio,
    dominio_ou_rota_lp: `/lp/${spec.slug}`,
    ordem: spec.ordem,
    apelidos_unidade: spec.apelidos_unidade,
    identidade_lp: spec.identidade_lp,
    contatos: spec.contatos,
    horarios_padrao: spec.horarios_padrao,
    horarios_especiais: spec.horarios_especiais,
    estacionamento_e_acesso: spec.estacionamento_e_acesso,
    servicos_e_facilidades: spec.servicos_e_facilidades,
    links_fallback: spec.links_fallback,
    ativo: true,
    atualizado_em: new Date().toISOString(),
  };

  if (existing?.id) {
    const { error } = await db.from("empreendimentos").update(payload).eq("id", existing.id);
    if (error) throw new Error(`Falha ao atualizar ${spec.nome}: ${error.message}`);
    return existing.id as string;
  }

  const { data: created, error } = await db
    .from("empreendimentos")
    .insert(payload)
    .select("id")
    .single();
  if (error || !created) throw new Error(`Falha ao criar ${spec.nome}: ${error?.message}`);
  return created.id as string;
}

async function ensureKnowledgeBase(opts: {
  name: string;
  category: string;
  objective: string;
  escopo: "global" | "empreendimento" | "sazonal";
  empreendimentoId: string | null;
}): Promise<string> {
  const { data: existing } = await db
    .from("knowledge_bases")
    .select("id")
    .eq("workspace_id", WORKSPACE_ID)
    .eq("name", opts.name)
    .maybeSingle();

  const tipoBase = opts.escopo === "empreendimento" ? "empresa_assunto" : opts.escopo;

  if (existing?.id) {
    await db
      .from("knowledge_bases")
      .update({
        category: opts.category,
        objective: opts.objective,
        escopo: opts.escopo,
        tipo_base: tipoBase,
        empreendimento_id: opts.empreendimentoId,
        max_documentos: 30,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id);
    return existing.id as string;
  }

  const { data: created, error } = await db
    .from("knowledge_bases")
    .insert({
      workspace_id: WORKSPACE_ID,
      name: opts.name,
      category: opts.category,
      objective: opts.objective,
      escopo: opts.escopo,
      tipo_base: tipoBase,
      empreendimento_id: opts.empreendimentoId,
      max_documentos: 30,
    })
    .select("id")
    .single();
  if (error || !created) throw new Error(`Falha ao criar KB ${opts.name}: ${error?.message}`);
  return created.id as string;
}

async function upsertKnowledgeDocument(opts: {
  baseId: string;
  title: string;
  sourceType: "md" | "url" | "txt";
  fileUrl?: string | null;
  markdownOrText: string;
  perguntasTipicas?: string[];
  tags?: string[];
}) {
  const parsed = parseAndChunkContent(opts.title, opts.sourceType, opts.markdownOrText, {
    url: opts.fileUrl ?? undefined,
  });

  const { data: existing } = await db
    .from("knowledge_documents")
    .select("id")
    .eq("workspace_id", WORKSPACE_ID)
    .eq("knowledge_base_id", opts.baseId)
    .eq("title", opts.title)
    .maybeSingle();

  let docId: string;
  if (existing?.id) {
    docId = existing.id as string;
    await db
      .from("knowledge_documents")
      .update({
        source_type: opts.sourceType,
        file_url: opts.fileUrl ?? null,
        file_size: opts.markdownOrText.length,
        content_json: parsed.contentJson,
        chunks_count: parsed.chunks.length,
        status: "ready",
        updated_at: new Date().toISOString(),
      })
      .eq("id", docId);
    await db.from("knowledge_chunks").delete().eq("document_id", docId);
  } else {
    const { data: doc, error } = await db
      .from("knowledge_documents")
      .insert({
        workspace_id: WORKSPACE_ID,
        knowledge_base_id: opts.baseId,
        title: opts.title,
        source_type: opts.sourceType,
        file_url: opts.fileUrl ?? null,
        file_size: opts.markdownOrText.length,
        content_json: parsed.contentJson,
        chunks_count: parsed.chunks.length,
        status: "ready",
      })
      .select("id")
      .single();
    if (error || !doc) {
      throw new Error(`Erro ao gravar doc "${opts.title}" na base ${opts.baseId}: ${error?.message}`);
    }
    docId = doc.id as string;
  }

  if (parsed.chunks.length > 0) {
    await db.from("knowledge_chunks").insert(
      parsed.chunks.map((c) => ({
        workspace_id: WORKSPACE_ID,
        knowledge_base_id: opts.baseId,
        document_id: docId,
        content: c.content,
        metadata: c.metadata,
        hash_conteudo: sha256(c.content),
        perguntas_tipicas: opts.perguntasTipicas ?? [],
        tags: opts.tags ?? [],
      })),
    );
  }
}

async function copyFilteredDocsFromLegacyBase(opts: {
  targetBaseId: string;
  urlPrefix: string;
  maxCopy: number;
  tag: string;
}) {
  const { data: legacyDocs } = await db
    .from("knowledge_documents")
    .select("id, title, file_url")
    .eq("knowledge_base_id", LEGACY_BRISA_PRAIA_KB_ID)
    .ilike("file_url", `${opts.urlPrefix}%`)
    .order("created_at", { ascending: true })
    .limit(opts.maxCopy);

  for (const doc of legacyDocs ?? []) {
    const { data: chunks } = await db
      .from("knowledge_chunks")
      .select("content")
      .eq("document_id", doc.id)
      .order("created_at", { ascending: true });

    const text = (chunks ?? [])
      .map((c) => String(c.content ?? "").trim())
      .filter(Boolean)
      .join("\n\n");

    if (!text) continue;
    await upsertKnowledgeDocument({
      baseId: opts.targetBaseId,
      title: String(doc.title),
      sourceType: "url",
      fileUrl: (doc.file_url as string | null) ?? null,
      markdownOrText: text,
      tags: [opts.tag, "portal_oficial"],
    });
  }
}

async function upsertAiAgent(spec: {
  fixedId?: string;
  name: string;
  role: string;
  papel: "orquestrador" | "atendimento_unidade" | "especialista_intencao";
  intencoesAtendidas: string[];
  targetAudience: string;
  toneOfVoice: string;
  primaryObjective: string;
  objectiveDescription: string;
  instructions: string;
  knowledgeBaseIds: string[];
  channels: string[];
  empreendimentosAtendidos?: string[];
  modoOperacao?: "visitante" | "comercial_agendamento" | "suporte_chamados" | "hibrido";
  exigeAutenticacaoChamados?: boolean;
  canaisVinculados?: Array<{ canal: string; ativo: boolean }>;
  areaGuardrail?: string;
  modeloIa?: string | null;
  changeSummary: string;
}): Promise<string> {
  const nowIso = new Date().toISOString();
  const baseQuery = spec.fixedId
    ? db.from("ai_agents").select("*").eq("id", spec.fixedId).maybeSingle()
    : db.from("ai_agents").select("*").eq("workspace_id", WORKSPACE_ID).eq("name", spec.name).maybeSingle();

  const { data: existing } = await baseQuery;

  const prevGuardrails = ((existing?.guardrails as Record<string, unknown> | null) ?? {}) as {
    versions?: Array<Record<string, unknown>>;
    active_version?: number;
    handoff_keywords?: string[];
  };
  const prevVersions: Array<Record<string, unknown>> = Array.isArray(prevGuardrails.versions)
    ? prevGuardrails.versions.map((v) => ({ ...v, is_active: false }))
    : [];
  const nextVersionNum =
    prevVersions.length > 0
      ? Math.max(...prevVersions.map((v) => Number(v.version ?? 0)), 0) + 1
      : 1;

  const handoffKeywords = Array.isArray(prevGuardrails.handoff_keywords)
    ? prevGuardrails.handoff_keywords
    : ["falar com humano", "atendente humano", "falar com consultor"];

  const newVersion = {
    version: nextVersionNum,
    name: spec.name,
    role: spec.role,
    target_audience: spec.targetAudience,
    tone_of_voice: spec.toneOfVoice,
    primary_objective: spec.primaryObjective,
    objective_description: spec.objectiveDescription,
    instructions: spec.instructions,
    knowledge_base_ids: spec.knowledgeBaseIds.slice(0, 5),
    channels: spec.channels,
    calendar_connection_id: existing?.calendar_connection_id ?? null,
    change_summary: spec.changeSummary,
    published_at: nowIso,
    created_at: nowIso,
    is_active: true,
  };

  const nextGuardrails: Record<string, unknown> = {
    ...prevGuardrails,
    ...(spec.areaGuardrail ? { area: spec.areaGuardrail } : {}),
    handoff_keywords: handoffKeywords,
    protect_pricing: false,
    versions: [...prevVersions, newVersion],
    active_version: nextVersionNum,
    draft: null,
  };

  const canaisVinculados = (
    spec.canaisVinculados ?? spec.channels.map((canal) => ({ canal, ativo: true }))
  ).slice(0, 5);

  const payload = {
    workspace_id: WORKSPACE_ID,
    name: spec.name,
    role: spec.role,
    papel: spec.papel,
    intencoes_atendidas: spec.intencoesAtendidas,
    modelo_ia: spec.modeloIa ?? null,
    target_audience: spec.targetAudience,
    tone_of_voice: spec.toneOfVoice,
    primary_objective: spec.primaryObjective,
    objective_description: spec.objectiveDescription,
    instructions: spec.instructions,
    knowledge_base_ids: spec.knowledgeBaseIds.slice(0, 5),
    channels: spec.channels,
    empreendimentos_atendidos: spec.empreendimentosAtendidos ?? [],
    modo_operacao: spec.modoOperacao ?? "visitante",
    exige_autenticacao_chamados: spec.exigeAutenticacaoChamados ?? false,
    canais_vinculados: canaisVinculados,
    guardrails: nextGuardrails,
    status: "active",
    updated_at: nowIso,
  };

  if (existing?.id) {
    const { error } = await db.from("ai_agents").update(payload).eq("id", existing.id);
    if (error) throw new Error(`Erro ao atualizar agente ${spec.name}: ${error.message}`);
    return existing.id as string;
  }

  const { data: created, error } = await db
    .from("ai_agents")
    .insert(payload)
    .select("id")
    .single();
  if (error || !created) throw new Error(`Erro ao criar agente ${spec.name}: ${error?.message}`);
  return created.id as string;
}

async function replaceImportedCmsCollection(
  table: "lp_banners_carrossel" | "lp_blocos_conteudo" | "diretorio_itens" | "campanhas_ofertas",
  empreendimentoId: string,
  rows: Array<Record<string, unknown>>,
) {
  await db.from(table).delete().eq("empreendimento_id", empreendimentoId);
  if (rows.length > 0) {
    const { error } = await db.from(table).insert(rows);
    if (error) throw new Error(`Erro ao inserir em ${table}: ${error.message}`);
  }
}

interface SlaRegraTemplate {
  categoria: string;
  palavras_chave: string[];
  prioridade: "critica" | "alta" | "media" | "baixa";
  prazo_texto: string;
  prazo_horas_sla: number;
  regime_atendimento: "24h" | "horario_comercial";
}

const SLA_SHOPPING_TEMPLATE: SlaRegraTemplate[] = [
  {
    categoria: "Emergência / Segurança / Incêndio",
    palavras_chave: ["incendio", "incêndio", "fogo", "fumaca", "fumaça", "gas", "gás", "vazamento de gas", "curto-circuito", "curto circuito", "alarme", "brigada", "bombeiro", "seguranca", "segurança", "emergencia", "emergência", "evacuacao", "evacuação", "sprinkler"],
    prioridade: "critica",
    prazo_texto: "atendimento imediato (até 30 minutos)",
    prazo_horas_sla: 0.5,
    regime_atendimento: "24h",
  },
  {
    categoria: "Elétrica / Falta de Energia",
    palavras_chave: ["eletrica", "elétrica", "energia", "sem luz", "falta de luz", "apagao", "apagão", "disjuntor", "quadro eletrico", "quadro elétrico", "tomada", "lampada", "lâmpada", "iluminacao", "iluminação", "voltagem", "220v", "110v"],
    prioridade: "alta",
    prazo_texto: "até 2 horas",
    prazo_horas_sla: 2,
    regime_atendimento: "horario_comercial",
  },
  {
    categoria: "Hidráulica / Vazamentos",
    palavras_chave: ["hidraulica", "hidráulica", "vazamento", "vazando", "agua", "água", "cano", "esgoto", "entupimento", "entupido", "infiltracao", "infiltração", "goteira", "torneira", "ralo", "banheiro", "pia"],
    prioridade: "alta",
    prazo_texto: "até 2 horas",
    prazo_horas_sla: 2,
    regime_atendimento: "horario_comercial",
  },
  {
    categoria: "Ar-Condicionado / Climatização",
    palavras_chave: ["ar-condicionado", "ar condicionado", "climatizacao", "climatização", "calor", "frio", "temperatura", "gelando", "ventilacao", "ventilação", "exaustao", "exaustão", "fancoil", "chiller"],
    prioridade: "media",
    prazo_texto: "até 4 horas",
    prazo_horas_sla: 4,
    regime_atendimento: "horario_comercial",
  },
  {
    categoria: "Manutenção Predial / Limpeza / Infraestrutura",
    palavras_chave: ["manutencao", "manutenção", "predial", "limpeza", "piso", "porta", "fechadura", "vidro", "parede", "teto", "gesso", "pintura", "elevador", "escada rolante", "infraestrutura", "reparo", "conserto"],
    prioridade: "media",
    prazo_texto: "até 24 horas",
    prazo_horas_sla: 24,
    regime_atendimento: "horario_comercial",
  },
  {
    categoria: "Logística / Docas / Administrativo",
    palavras_chave: ["logistica", "logística", "doca", "docas", "carga", "descarga", "entrega", "fornecedor", "autorizacao", "autorização", "obra", "reforma", "administracao", "administração", "cracha", "crachá", "estacionamento", "boleto", "contrato"],
    prioridade: "baixa",
    prazo_texto: "até 48 horas",
    prazo_horas_sla: 48,
    regime_atendimento: "horario_comercial",
  },
];

const SLA_CORPORATE_24H_TEMPLATE: SlaRegraTemplate[] = [
  {
    categoria: "Emergência Predial / Segurança 24h",
    palavras_chave: ["emergencia", "emergência", "incendio", "incêndio", "fogo", "fumaca", "fumaça", "gas", "gás", "alarme", "brigada", "seguranca", "segurança", "invasao", "invasão", "socorro", "sprinkler", "curto"],
    prioridade: "critica",
    prazo_texto: "atendimento imediato (até 15 minutos)",
    prazo_horas_sla: 0.25,
    regime_atendimento: "24h",
  },
  {
    categoria: "Elevadores / Controle de Acesso / Catracas",
    palavras_chave: ["elevador", "elevadores", "preso no elevador", "catraca", "catracas", "acesso", "portaria", "cracha", "crachá", "biometria", "reconhecimento facial", "cancelas", "garagem", "heliponto"],
    prioridade: "critica",
    prazo_texto: "até 1 hora",
    prazo_horas_sla: 1,
    regime_atendimento: "24h",
  },
  {
    categoria: "Elétrica / Gerador / Nobreak",
    palavras_chave: ["eletrica", "elétrica", "energia", "gerador", "nobreak", "sem luz", "falta de energia", "disjuntor", "quadro", "tomada", "iluminacao", "iluminação", "apagao", "apagão"],
    prioridade: "alta",
    prazo_texto: "até 1 hora",
    prazo_horas_sla: 1,
    regime_atendimento: "24h",
  },
  {
    categoria: "Hidráulica / Vazamentos / Infiltração",
    palavras_chave: ["hidraulica", "hidráulica", "vazamento", "vazando", "agua", "água", "infiltracao", "infiltração", "cano", "esgoto", "entupimento", "entupido", "goteira", "copa", "banheiro"],
    prioridade: "alta",
    prazo_texto: "até 2 horas",
    prazo_horas_sla: 2,
    regime_atendimento: "24h",
  },
  {
    categoria: "Climatização / Ar-Condicionado Central",
    palavras_chave: ["ar-condicionado", "ar condicionado", "climatizacao", "climatização", "temperatura", "calor", "frio", "chiller", "fancoil", "vrf", "ventilacao", "ventilação"],
    prioridade: "media",
    prazo_texto: "até 4 horas",
    prazo_horas_sla: 4,
    regime_atendimento: "24h",
  },
  {
    categoria: "Manutenção Predial / Limpeza / Concierge",
    palavras_chave: ["manutencao", "manutenção", "limpeza", "concierge", "sala", "laje", "porta", "vidro", "piso", "reparo", "pintura", "auditorio", "auditório", "business center", "mudanca", "mudança", "entrega", "administrativo"],
    prioridade: "baixa",
    prazo_texto: "até 24 horas",
    prazo_horas_sla: 24,
    regime_atendimento: "horario_comercial",
  },
];

async function seedSlaRegras(empreendimentoId: string, template: "shopping" | "corporate_24h") {
  const rules = template === "corporate_24h" ? SLA_CORPORATE_24H_TEMPLATE : SLA_SHOPPING_TEMPLATE;
  const { data: existing } = await db
    .from("sla_regras")
    .select("categoria")
    .eq("empreendimento_id", empreendimentoId);

  const existingKeys = new Set(
    (existing ?? []).map((row) => String(row.categoria ?? "").trim().toLowerCase()),
  );

  const toInsert = rules
    .filter((r) => !existingKeys.has(r.categoria.trim().toLowerCase()))
    .map((r) => ({
      workspace_id: WORKSPACE_ID,
      empreendimento_id: empreendimentoId,
      categoria: r.categoria,
      palavras_chave: r.palavras_chave,
      prioridade: r.prioridade,
      prazo_texto: r.prazo_texto,
      prazo_horas_sla: r.prazo_horas_sla,
      regime_atendimento: r.regime_atendimento,
      ativo: true,
    }));

  if (toInsert.length > 0) {
    const { error } = await db.from("sla_regras").insert(toInsert);
    if (error) throw new Error(`Erro ao semear sla_regras (${empreendimentoId}): ${error.message}`);
  }
}

async function seedConfigCustosAtendimento(empreendimentoId: string) {
  const defaults = [
    {
      cargo: "Atendente SAC / Visitante",
      tipo_atendimento: "sac_visitante",
      custo_hora: 25,
      minutos_poupados: 4,
    },
    {
      cargo: "Analista Comercial / Vendas",
      tipo_atendimento: "comercial_vendas",
      custo_hora: 45,
      minutos_poupados: 8,
    },
    {
      cargo: "Assistente de Manutenção / Operações",
      tipo_atendimento: "manutencao_operacoes",
      custo_hora: 35,
      minutos_poupados: 6,
    },
  ] as const;

  const { data: existing } = await db
    .from("config_custos_atendimento")
    .select("tipo_atendimento")
    .eq("workspace_id", WORKSPACE_ID)
    .eq("empreendimento_id", empreendimentoId);

  const existingTypes = new Set((existing ?? []).map((row) => String(row.tipo_atendimento ?? "")));

  const toInsert = defaults
    .filter((d) => !existingTypes.has(d.tipo_atendimento))
    .map((d) => ({
      workspace_id: WORKSPACE_ID,
      empreendimento_id: empreendimentoId,
      cargo: d.cargo,
      tipo_atendimento: d.tipo_atendimento,
      custo_hora: d.custo_hora,
      minutos_poupados: d.minutos_poupados,
      ativo: true,
    }));

  if (toInsert.length > 0) {
    const { error } = await db.from("config_custos_atendimento").insert(toInsert);
    if (error) {
      throw new Error(`Erro ao semear config_custos_atendimento (${empreendimentoId}): ${error.message}`);
    }
  }
}

async function main() {
  console.log("🚀 Iniciando provisionamento Grupo Mendes na Plataforma Unificada...");

  // 1. Empreendimentos
  const praiamarId = await upsertEmpreendimento({
    nome: "Praiamar Shopping",
    slug: "praiamar-shopping",
    tipo_negocio: "shopping",
    ordem: 1,
    apelidos_unidade: ["praiamar", "shopping praiamar", "praia mar", "aparecida santos"],
    identidade_lp: {
      logo_url: "https://praiamarshopping.com.br/wp-content/uploads/2021/07/LOGO-PRAIAMAR-SHOPPING_-1.png",
      titulo_seo: "Praiamar Shopping — Santos/SP | Compras, Gastronomia e Cinema",
      descricao_seo:
        "Mais de 200 lojas, grandes marcas, 10 salas de cinema Cinemark, hipermercado e mais de 30 opções gastronômicas na Aparecida, Santos.",
      texto_hero: "Praiamar Shopping — Inspirado em você",
      subtitulo_hero:
        "O maior e mais completo shopping da Baixada Santista, no coração da Aparecida em Santos.",
      cta_principal: { texto: "Conhecer Lojas & Gastronomia", url: "https://praiamarshopping.com.br/lojas/" },
    },
    contatos: {
      endereco_completo: "Rua Alexandre Martins, 80 — Aparecida, Santos - SP, CEP 11025-905",
      link_mapa: "https://maps.google.com/?q=Rua+Alexandre+Martins+80+Santos+SP",
      telefone: "(13) 3279-2000",
      whatsapp: null,
      email: null,
      redes_sociais: [
        "https://www.instagram.com/shoppingpraiamar",
        "https://www.facebook.com/shoppingpraiamar/",
      ],
      sac_ou_administracao: "SAC (13) 3279-2000 | Assessoria de Imprensa (13) 3061-2201",
    },
    horarios_padrao: [
      { area: "Lojas, Quiosques e Alimentação (Seg a Sáb)", horarios: "10h às 22h" },
      { area: "Praça de Alimentação (Domingos e Feriados)", horarios: "11h às 22h" },
      { area: "Lojas e Quiosques (Domingos e Feriados)", horarios: "15h às 21h" },
    ],
    horarios_especiais: [],
    estacionamento_e_acesso:
      "Mais de 1.196 vagas fixas no estacionamento, com acesso facilitado e integração ao Lounge Praiamar, Praiamar Corporate e Sheraton Santos Hotel.",
    servicos_e_facilidades: [
      "Mais de 200 lojas",
      "10 salas de cinema",
      "Praça Pet",
      "Lounge Praiamar",
      "Hipermercado",
      "Praça de Alimentação (+1.100 lugares)",
    ],
    links_fallback: {
      programacao_cinema: "https://www.cinemark.com.br/santos/cinemas/praiamar-shopping",
      locacao: "https://praiamarshopping.com.br/comercializacao/",
      site_oficial: "https://praiamarshopping.com.br/",
    },
  });

  const brisamarId = await upsertEmpreendimento({
    nome: "Brisamar Shopping",
    slug: "brisamar-shopping",
    tipo_negocio: "shopping",
    ordem: 2,
    apelidos_unidade: ["brisamar", "shopping brisamar", "brisa mar", "sao vicente"],
    identidade_lp: {
      logo_url: "https://brisamarshopping.com.br/wp-content/uploads/2023/01/logo-brisamar-completo-1.png",
      titulo_seo: "Brisamar Shopping — São Vicente/SP | Lojas, Cine Roxy e Lazer",
      descricao_seo:
        "Inaugurado em 2007 pelo Grupo Mendes, o primeiro e principal shopping de São Vicente a uma quadra da praia do Gonzaguinha.",
      texto_hero: "Brisamar Shopping — O Shopping de São Vicente",
      subtitulo_hero: "4 pisos de lojas, supermercado, Cine Roxy e passarela aérea para o estacionamento.",
      cta_principal: { texto: "Ver Lojas e Serviços", url: "https://brisamarshopping.com.br/lojas/" },
    },
    contatos: {
      endereco_completo: "Rua Frei Gaspar, 365 — Centro, São Vicente - SP, CEP 11310-060",
      link_mapa: "https://maps.google.com/?q=Rua+Frei+Gaspar+365+Sao+Vicente+SP",
      telefone: "(13) 3579-9800",
      whatsapp: "+5513996418957",
      email: "recepcao@brisamarshopping.com.br",
      redes_sociais: ["https://brisamarshopping.com.br/"],
      sac_ou_administracao:
        "Administração: Seg a Sex 10h às 19h | Sáb 10h às 14h — Tel (13) 3579-9800 | Estacionamento WhatsApp (13) 99641-8957",
    },
    horarios_padrao: [
      { area: "Shopping e Lojas (Segunda a Sábado)", horarios: "10h às 22h" },
      { area: "Shopping e Lojas (Domingos)", horarios: "12h às 22h" },
      { area: "Estacionamento (Todos os dias)", horarios: "07h às 22h" },
      { area: "Administração", horarios: "Seg a Sex 10h às 19h | Sáb 10h às 14h" },
    ],
    horarios_especiais: [],
    estacionamento_e_acesso:
      "Edifício-garagem aberto diariamente das 07h às 22h com contato via WhatsApp/Telegram (13) 99641-8957, conectado ao shopping por uma passarela aérea sobre a rua, a uma quadra da praia do Gonzaguinha.",
    servicos_e_facilidades: [
      "4 Pisos de Lojas",
      "Cine Roxy (4º Piso)",
      "Supermercado",
      "Passarela Aérea para Estacionamento",
      "Balcão de Promoções (3º Piso)",
      "Praça de Alimentação (4º Piso)",
    ],
    links_fallback: {
      programacao_cinema: "https://cineroxy.com.br/",
      locacao: "https://brisamarshopping.com.br/fale-conosco/",
      site_oficial: "https://brisamarshopping.com.br/",
    },
  });

  const villamarId = await upsertEmpreendimento({
    nome: "Shopping Villamar",
    slug: "shopping-villamar",
    tipo_negocio: "shopping",
    ordem: 3,
    apelidos_unidade: [
      "villamar",
      "villa mar",
      "villamar shopping",
      "praia grande",
      "novo shopping",
      "vila mirim",
    ],
    identidade_lp: {
      logo_url: null,
      titulo_seo: "Shopping Villamar — Praia Grande/SP | Grupo Mendes",
      descricao_seo:
        "Empreendimento do Grupo Mendes em Praia Grande com 42.000 m² de ABL em 3 pavimentos, na Av. Presidente Kennedy, 9001.",
      texto_hero: "Shopping Villamar — O Novo Marco Comercial de Praia Grande",
      subtitulo_hero:
        "42.000 m² de ABL, 3 pavimentos, âncoras confirmadas e oportunidades exclusivas para lojistas na Av. Presidente Kennedy, 9001.",
      cta_principal: { texto: "Falar com Expansão Comercial", url: "https://grupomendes.com.br/" },
    },
    contatos: {
      endereco_completo: "Av. Presidente Kennedy, 9001 — Vila Mirim (próximo ao Paço Municipal), Praia Grande - SP",
      link_mapa: "https://maps.google.com/?q=Avenida+Presidente+Kennedy+9001+Praia+Grande+SP",
      telefone: "(13) 3228-7500",
      whatsapp: null,
      email: "contato@grupomendes.com.br",
      redes_sociais: ["https://grupomendes.com.br/"],
      sac_ou_administracao: "Diretoria Comercial & Expansão Grupo Mendes — Tel (13) 3228-7500",
    },
    horarios_padrao: [
      {
        area: "Fase do Empreendimento",
        horarios: "Projeto em implantação e comercialização ativa (previsão de inauguração institucional no final de 2028)",
      },
      {
        area: "Atendimento Comercial e Locação de Lojas",
        horarios: "Atendimento digital 24h pelo WhatsApp/IA e executivos de segunda a sexta pelo (13) 3228-7500",
      },
    ],
    horarios_especiais: [],
    estacionamento_e_acesso:
      "Localizado na Av. Presidente Kennedy, 9001, eixo principal de Praia Grande, com 42.000 m² de Área Bruta Locável (ABL) distribuídos em 3 pavimentos completos.",
    servicos_e_facilidades: [
      "42.000 m² de ABL",
      "3 Pavimentos (Pisos 1, 2 e 3)",
      "100+ Operações Locadas Confirmadas",
      "Praça de Alimentação e Cinema (3º Piso)",
      "Tour Arquitetônico 3D Comercial",
    ],
    links_fallback: {
      programacao_cinema: "https://grupomendes.com.br/",
      locacao: "https://grupomendes.com.br/",
      site_oficial: "https://grupomendes.com.br/",
    },
  });

  const corporateId = await upsertEmpreendimento({
    nome: "Praiamar Corporate",
    slug: "praiamar-corporate",
    tipo_negocio: "predio_comercial",
    ordem: 4,
    apelidos_unidade: [
      "corporate",
      "praiamar corporate",
      "edificio corporate",
      "predio comercial",
      "alameda armenio mendes",
    ],
    identidade_lp: {
      logo_url: null,
      titulo_seo: "Praiamar Corporate — Santos/SP | Salas e Lajes Corporativas Grupo Mendes",
      descricao_seo:
        "Complexo empresarial de alto padrão integrado ao Praiamar Shopping e Sheraton Santos Hotel, com heliponto, Business Center e funcionamento 24h.",
      texto_hero: "Praiamar Corporate — Hub Empresarial de Alto Padrão em Santos",
      subtitulo_hero:
        "Salas e lajes corporativas de 31,10 m² a 1.790,75 m², funcionamento 24 horas, heliponto e integração com o Praiamar Shopping.",
      cta_principal: { texto: "Conhecer Salas & Lajes", url: "https://praiamarcorporate.com.br/" },
    },
    contatos: {
      endereco_completo: "Alameda Armênio Mendes, 66 — Aparecida, Santos - SP, CEP 11035-260",
      link_mapa: "https://maps.google.com/?q=Alameda+Armenio+Mendes+66+Santos+SP",
      telefone: "(13) 3207-1500",
      whatsapp: null,
      email: "concierge@praiamarcorporate.com.br",
      redes_sociais: ["https://praiamarcorporate.com.br/"],
      sac_ou_administracao:
        "Concierge (13) 3207-1500 | Central de Vendas Grupo Mendes (13) 3228-7500 | Assessoria (13) 3061-2201",
    },
    horarios_padrao: [
      {
        area: "Acesso ao Edifício, Portaria e Segurança",
        horarios: "Aberto 24 horas (com controle de acesso eletrônico por catracas e pré-identificação)",
      },
      {
        area: "Escritórios, Consultórios e Empresas",
        horarios: "Conforme horário comercial de cada empresa/profissional instalado",
      },
    ],
    horarios_especiais: [],
    estacionamento_e_acesso:
      "Acesso pela Alameda Armênio Mendes, 66, com estacionamento corporativo e vagas com carregador para veículos elétricos, catracas inteligentes, CFTV, heliponto com hangar para até 4 helicópteros e passarela integrada ao Praiamar Shopping e Sheraton Santos Hotel.",
    servicos_e_facilidades: [
      "Acesso 24 horas",
      "Heliponto e Hangar (4 helicópteros)",
      "Business Center & Auditório",
      "Vagas para Veículos Elétricos",
      "Passarela para Praiamar Shopping e Sheraton",
      "Elevadores Inteligentes e Piso Elevado",
    ],
    links_fallback: {
      locacao: "https://praiamarcorporate.com.br/",
      site_oficial: "https://praiamarcorporate.com.br/",
    },
  });

  console.log("✅ 4 Empreendimentos criados/atualizados:", { praiamarId, brisamarId, villamarId, corporateId });

  // 2. Bases de Conhecimento (Global preservada + 4 isoladas <= 30 docs)
  await db
    .from("knowledge_bases")
    .update({ escopo: "global", empreendimento_id: null, max_documentos: 30 })
    .eq("id", GLOBAL_KB_ID);

  await upsertKnowledgeDocument({
    baseId: GLOBAL_KB_ID,
    title: "Portfólio Oficial — Grupo Mendes (Malls & Corporate)",
    sourceType: "md",
    fileUrl: "https://grupomendes.com.br/",
    tags: ["grupo mendes", "portfolio", "unidades", "institucional"],
    perguntasTipicas: [
      "Quais shoppings e empreendimentos fazem parte do Grupo Mendes?",
      "Onde ficam os empreendimentos do Grupo Mendes?",
    ],
    markdownOrText: `# Portfólio Oficial do Grupo Mendes

O **Grupo Mendes** possui mais de 50 anos de história na Baixada Santista e Litoral de São Paulo, atuando em shopping centers, incorporação imobiliária, hotelaria e serviços (sede na Alameda Armênio Mendes, 66 — 24º andar, Santos/SP, CEP 11035-260, telefone (13) 3228-7500).

## Nossos 4 Empreendimentos Atendidos na Plataforma
1. **Praiamar Shopping** (Santos/SP — Bairro Aparecida): maior e mais completo shopping da Baixada Santista, inaugurado em 2000, com mais de 200 operações, 10 salas de cinema e 1.196+ vagas.
2. **Brisamar Shopping** (São Vicente/SP — Centro): primeiro e principal shopping da cidade (desde 2007), 4 pisos de lojas, supermercado, Cine Roxy e passarela aérea para estacionamento.
3. **Shopping Villamar** (Praia Grande/SP — Av. Pres. Kennedy, 9001): novo grande shopping do grupo em implantação e comercialização ativa, com 42.000 m² de ABL em 3 pavimentos.
4. **Praiamar Corporate** (Santos/SP — Alameda Armênio Mendes, 66): complexo empresarial 24h integrado ao Praiamar Shopping e Sheraton Santos Hotel, com salas de 31,10 m² a lajes de 1.790,75 m², heliponto e Business Center.`,
  });

  await upsertKnowledgeDocument({
    baseId: GLOBAL_KB_ID,
    title: "Playbook Comercial de Locação — Lojas, Quiosques e Salas (CDU e CO)",
    sourceType: "md",
    tags: ["locacao", "comercial", "cdu", "custo de ocupacao", "suc", "ressalvas"],
    perguntasTipicas: [
      "Como funciona para alugar uma loja no shopping?",
      "O que é CDU e Custo de Ocupação?",
      "Qual o prazo de análise de ressalvas contratuais?",
    ],
    markdownOrText: `# Diretrizes Comerciais de Locação — Grupo Mendes

## Componentes do Negócio para Lojistas
- **CDU (Cessão de Direito de Uso)**: valor referente ao direito de utilização do espaço comercial (SUC).
- **Custo de Ocupação (CO)**: composto por Aluguel Mínimo, Aluguel Percentual/Variável sobre faturamento, Condomínio e Fundo de Promoção e Propaganda (FPP).
- **Fundo de Reserva Pré-Inaugural (projetos em implantação como Villamar)**: taxa de 40% do CO bruto devida a partir da disponibilização do espaço até a inauguração.

## Fluxo Comercial em 6 Etapas
1. Prospecção e atendimento inicial (coleta de marca/razão social, segmento de atuação, metragem desejada e unidade de interesse).
2. Qualificação comercial (aderência ao tenant mix).
3. Alinhamento técnico (planta, testada, piso e especificações de entrega).
4. Proposta comercial formal.
5. Análise de ressalvas (parecer técnico dividido entre Comercial, Jurídico/Locações e Operacional com prazo de até **2 dias úteis**).
6. Aprovação cadastral, assinatura dos contratos (Locação SUC e CDU) e liberação para obra.`,
  });

  await upsertKnowledgeDocument({
    baseId: GLOBAL_KB_ID,
    title: "Regras de Ouro e Política Anti-Alucinação dos Agentes",
    sourceType: "md",
    tags: ["governanca", "seguranca", "anti-alucinacao", "sac"],
    markdownOrText: `# Política de Confiabilidade (Zero Alucinação)
- Nunca invente telefones pessoais de gerentes, diretores ou administradores para conceder descontos ou favores comerciais; encaminhe sempre pelos canais oficiais ou SAC de cada unidade.
- Nunca invente lojas que não constam no diretório ativo da unidade consultada.
- Nunca cite eventos ou promoções com data encerrada.
- Se uma grade de cinema ou valores específicos de m² de um SUC não estiverem carregados, admita com transparência e forneça o link oficial de fallback ou convide para reunião com o executivo comercial.`,
  });

  const praiamarKbId = await ensureKnowledgeBase({
    name: "Praiamar Shopping — Base Oficial",
    category: "Unidade",
    objective: "Informações oficiais, horários, lojas, serviços e regulamentos do Praiamar Shopping (Santos)",
    escopo: "empreendimento",
    empreendimentoId: praiamarId,
  });

  await copyFilteredDocsFromLegacyBase({
    targetBaseId: praiamarKbId,
    urlPrefix: "https://praiamarshopping.com.br",
    maxCopy: 22,
    tag: "praiamar",
  });

  await upsertKnowledgeDocument({
    baseId: praiamarKbId,
    title: "Praiamar Shopping — Ficha Técnica, Horários e Contatos",
    sourceType: "md",
    fileUrl: "https://praiamarshopping.com.br/contato/",
    tags: ["praiamar", "horarios", "estacionamento", "endereco", "santos"],
    perguntasTipicas: [
      "Que horas abre o Praiamar Shopping hoje e no domingo?",
      "Qual o endereço e telefone do Praiamar Shopping?",
      "Quantas vagas de estacionamento tem o Praiamar?",
    ],
    markdownOrText: `# Praiamar Shopping — Dados Oficiais (Santos/SP)
- **Endereço**: Rua Alexandre Martins, 80 — Aparecida, Santos - SP, CEP 11025-905.
- **Telefone / SAC**: (13) 3279-2000 | Assessoria de Imprensa: (13) 3061-2201.
- **Porte**: 40.693 m² de ABL, mais de 200 operações, 10 salas de cinema, 1.100 lugares na Praça de Alimentação, mais de 1.196 vagas fixas no estacionamento, fluxo superior a 1,1 milhão de pessoas por mês.
- **Horário de Funcionamento**:
  - **Segunda a Sábado**: Lojas, quiosques e alimentação das **10h às 22h**.
  - **Domingos e Feriados**: Praça de alimentação das **11h às 22h**; Lojas e Quiosques das **15h às 21h**.
- **Diferenciais**: Hipermercado integrado, Lounge Praiamar, Praça Pet e conexão direta ao Praiamar Corporate e Sheraton Santos Hotel.`,
  });

  await upsertKnowledgeDocument({
    baseId: praiamarKbId,
    title: "Praiamar Shopping — FAQ e Serviços ao Visitante",
    sourceType: "md",
    fileUrl: "https://praiamarshopping.com.br/servicos/",
    tags: ["praiamar", "faq", "pet", "servicos", "cinema"],
    perguntasTipicas: [
      "O Praiamar Shopping aceita pets?",
      "Qual a programação do cinema no Praiamar?",
    ],
    markdownOrText: `# Serviços e Regras do Praiamar Shopping
- **Praça Pet**: O Praiamar possui espaço e regulamento próprio para visitação com pets (Praça Pet).
- **Gastronomia e Lazer**: Mais de 30 opções gastronômicas (como Madero, Outback, Bacio di Latte, Borelli, Burger King, McDonald's, KFC, Pizza Hut, Mania de Churrasco, Gendai, Spoleto, Vivenda do Camarão) e 10 salas de cinema.
- **Comercialização (Lojas, Quiosques e Mídia)**: Contato oficial pelo telefone (13) 3279-2000 ou página oficial https://praiamarshopping.com.br/comercializacao/.`,
  });

  const brisamarKbId = await ensureKnowledgeBase({
    name: "Brisamar Shopping — Base Oficial",
    category: "Unidade",
    objective: "Informações oficiais, pisos, lojas, estacionamento, Cine Roxy e promoções do Brisamar Shopping (São Vicente)",
    escopo: "empreendimento",
    empreendimentoId: brisamarId,
  });

  await copyFilteredDocsFromLegacyBase({
    targetBaseId: brisamarKbId,
    urlPrefix: "https://brisamarshopping.com.br",
    maxCopy: 20,
    tag: "brisamar",
  });

  await upsertKnowledgeDocument({
    baseId: brisamarKbId,
    title: "Brisamar Shopping — Ficha Técnica, Horários e Estacionamento",
    sourceType: "md",
    fileUrl: "https://brisamarshopping.com.br/fale-conosco/",
    tags: ["brisamar", "horarios", "estacionamento", "sao vicente"],
    perguntasTipicas: [
      "Qual o horário de funcionamento e estacionamento do Brisamar Shopping?",
      "Onde fica o Brisamar Shopping e qual o WhatsApp do estacionamento?",
    ],
    markdownOrText: `# Brisamar Shopping — Dados Oficiais (São Vicente/SP)
- **Endereço**: Rua Frei Gaspar, nº 365 — Centro, São Vicente - SP, CEP 11310-060 (a uma quadra da praia do Gonzaguinha).
- **Horário do Shopping**: Segunda a Sábado das **10h às 22h** | Domingos das **12h às 22h**.
- **Horário do Estacionamento**: Aberto diariamente das **07h às 22h**, conectado por passarela aérea sobre a rua. Contato WhatsApp/Telegram do Estacionamento: **(13) 99641-8957**.
- **Administração e Contatos**: Seg a Sex das 10h às 19h e Sábado das 10h às 14h | Telefone: **(13) 3579-9800** | E-mail recepção: **recepcao@brisamarshopping.com.br**.
- **Estrutura**: 4 pisos de lojas, supermercado, Praça de Alimentação e salas de cinema **Cine Roxy** (4º Piso — as únicas da cidade).`,
  });

  await upsertKnowledgeDocument({
    baseId: brisamarKbId,
    title: "Brisamar Shopping — Regras Oficiais de Campanhas (Natal 2026 Comprou Ganhou Natura)",
    sourceType: "md",
    fileUrl: "https://brisamarshopping.com.br/comprou-ganhou-natura/",
    tags: ["brisamar", "promocao", "natura", "prizor", "natal"],
    markdownOrText: `# Campanha de Natal 2026 Brisamar — Comprou Ganhou Natura
- **Período**: de 08/11/2026 (10h) até 06/01/2027 (22h) ou término do estoque (Certificado SPA/ME nº 02.053914/2026).
- **Mecânica**: Compras iguais ou superiores a **R$ 600,00** (podendo somar até 3 notas fiscais) nas lojas participantes dão direito a 1 brinde (Sabonete Natura Tododia 5x90g), limitado a 1 brinde por CPF.
- **Cadastro e Retirada**: Cadastro das notas fiscais contendo o CPF do próprio participante no aplicativo **PRIZOR**, com retirada presencial no balcão de atendimento da promoção no **3º piso**.
- **Restrições**: Não são válidos comprovantes de estacionamento, cinema/jogos, casas lotéricas, serviços bancários, medicamentos, bebidas alcoólicas e notas sem CPF ou com CPF de terceiros.`,
  });

  const villamarKbId = await ensureKnowledgeBase({
    name: "Shopping Villamar — Base Oficial",
    category: "Unidade",
    objective: "Ficha técnica, plantas, mix confirmado, unidades disponíveis e regras comerciais de locação do Shopping Villamar",
    escopo: "empreendimento",
    empreendimentoId: villamarId,
  });

  const villamarStores = loadVillamarStores();
  const villamarLocadas = villamarStores.filter((s) => s.status === "locada");
  const villamarDisp = villamarStores.filter((s) => s.status === "disponivel");

  await upsertKnowledgeDocument({
    baseId: villamarKbId,
    title: "Shopping Villamar — Ficha Técnica Oficial e Estágio do Projeto",
    sourceType: "md",
    tags: ["villamar", "praia grande", "abl", "inauguracao"],
    perguntasTipicas: [
      "Onde vai ficar o Shopping Villamar e quando inaugura?",
      "Qual o tamanho do Shopping Villamar?",
    ],
    markdownOrText: `# Shopping Villamar — Praia Grande/SP
- **Localização**: Av. Presidente Kennedy, 9001 — Vila Mirim, próximo ao Paço Municipal de Praia Grande/SP.
- **Empreendedor**: Grupo Mendes.
- **Área Bruta Locável (ABL)**: **42.000 m²** distribuídos em **3 pavimentos** (1º Pavimento, 2º Pavimento e 3º Pavimento com Praça de Alimentação e Cinema).
- **Status Atual**: Em implantação e comercialização ativa. De acordo com a base oficial registrada, a previsão de inauguração é no **final de 2028** (diferencie sempre este status em implantação dos shoppings já em operação como Praiamar e Brisamar).
- **Mix Comercial**: ${villamarLocadas.length} operações já locadas e ${villamarDisp.length} unidades disponíveis mapeadas para comercialização no Tour 3D.`,
  });

  const floor1Locadas = villamarLocadas.filter((s) => s.floor === 1);
  const floor23Locadas = villamarLocadas.filter((s) => s.floor >= 2);

  await upsertKnowledgeDocument({
    baseId: villamarKbId,
    title: "Shopping Villamar — Lojas Confirmadas (1º Pavimento)",
    sourceType: "md",
    tags: ["villamar", "lojas", "piso 1", "ancoras"],
    markdownOrText:
      `# Lojas Confirmadas — Shopping Villamar (1º Pavimento)\n\n` +
      floor1Locadas
        .map((s) => `- **${s.name}** (${s.code}) — ${s.area} | ${s.category} (${s.segment})`)
        .join("\n"),
  });

  await upsertKnowledgeDocument({
    baseId: villamarKbId,
    title: "Shopping Villamar — Lojas Confirmadas (2º e 3º Pavimentos)",
    sourceType: "md",
    tags: ["villamar", "lojas", "piso 2", "piso 3"],
    markdownOrText:
      `# Lojas Confirmadas — Shopping Villamar (2º e 3º Pavimentos)\n\n` +
      floor23Locadas
        .map((s) => `- **${s.name}** (${s.code} — ${s.floor}º Pavimento) — ${s.area} | ${s.category} (${s.segment})`)
        .join("\n"),
  });

  const dispByFloor = [1, 2, 3].map((fl) => {
    const list = villamarDisp.filter((s) => s.floor === fl);
    const sample = list
      .slice(0, 20)
      .map((s) => `${s.code} (${s.area}, ${s.category})`)
      .join("; ");
    return `## ${fl}º Pavimento (${list.length} unidades disponíveis)\nExemplos de SUCs e metragens: ${sample}`;
  });

  await upsertKnowledgeDocument({
    baseId: villamarKbId,
    title: "Shopping Villamar — Espaços Disponíveis para Locação (SUCs)",
    sourceType: "md",
    tags: ["villamar", "locacao", "suc", "disponiveis", "metragem"],
    perguntasTipicas: [
      "Quais tamanhos de lojas existem disponíveis no Villamar?",
      "Ainda tem loja disponível no 1º piso do Villamar?",
    ],
    markdownOrText: `# Espaços Disponíveis para Locação no Shopping Villamar\nTotal de ${villamarDisp.length} unidades disponíveis mapeadas para prospecção.\n\n${dispByFloor.join("\n\n")}`,
  });

  await upsertKnowledgeDocument({
    baseId: villamarKbId,
    title: "Shopping Villamar — Regras Comerciais para Lojistas (CDU, CO e Pré-Inaugural)",
    sourceType: "md",
    tags: ["villamar", "cdu", "fpp", "contrato", "ressalvas"],
    markdownOrText: `# Condições Comerciais — Shopping Villamar
- **Instrumentos**: Cessão de Direito de Uso (CDU) + Contrato de Locação SUC (com possibilidade de fiador).
- **Custo de Ocupação (CO)**: Aluguel Mínimo + Aluguel Percentual/Variável + Condomínio + Fundo de Promoção/Propaganda (FPP).
- **Fundo de Reserva Pré-Inaugural**: Taxa de **40% do Custo de Ocupação bruto**, devida a partir da disponibilização do espaço até a inauguração do shopping.
- **Parecer de Ressalvas Contratuais**: Análise conjunta Comercial, Jurídico/Locações e Operacional em até **2 dias úteis**.
- **Argumentos de Negócio**: Crescimento populacional e comercial de Praia Grande, forte fluxo sazonal turístico e carência de shopping regional moderno com âncoras já confirmadas (Renner, Lojas Mel, Drogaria São Paulo, Natura, Havaianas, Casa Bauducco, Lupo, Claro, CVC).`,
  });

  const corporateKbId = await ensureKnowledgeBase({
    name: "Praiamar Corporate — Base Oficial",
    category: "Unidade",
    objective: "Informações de acesso 24h, concierge, heliponto, Business Center e locação de salas/lajes do Praiamar Corporate",
    escopo: "empreendimento",
    empreendimentoId: corporateId,
  });

  await upsertKnowledgeDocument({
    baseId: corporateKbId,
    title: "Praiamar Corporate — Ficha Técnica, Endereço e Contatos",
    sourceType: "md",
    fileUrl: "https://praiamarcorporate.com.br/",
    tags: ["corporate", "endereco", "concierge", "santos"],
    perguntasTipicas: [
      "Qual o endereço e telefone do Praiamar Corporate?",
      "O Praiamar Corporate funciona 24 horas?",
    ],
    markdownOrText: `# Praiamar Corporate — Santos/SP
- **Endereço**: Alameda Armênio Mendes, nº 66 — Aparecida, Santos - SP, CEP 11035-260.
- **Concierge / Telefone Principal**: **(13) 3207-1500** | E-mail: **concierge@praiamarcorporate.com.br**.
- **Central de Vendas Grupo Mendes**: **(13) 3228-7500** | Assessoria: (13) 3061-2201.
- **Funcionamento**: Complexo aberto **24 horas** (acesso dos escritórios e consultórios conforme horário de cada empresa instalada).
- **Integração**: Conectado diretamente por passarela ao **Praiamar Shopping** e integrado ao complexo que inclui o **Sheraton Santos Hotel** e o **Praiamar Residence**.`,
  });

  await upsertKnowledgeDocument({
    baseId: corporateKbId,
    title: "Praiamar Corporate — Salas Comerciais, Lajes, Heliponto e Infraestrutura",
    sourceType: "md",
    fileUrl: "https://praiamarcorporate.com.br/",
    tags: ["corporate", "salas", "lajes", "heliponto", "business center", "locacao"],
    perguntasTipicas: [
      "Quais metragens de salas e lajes existem no Praiamar Corporate?",
      "O Praiamar Corporate tem heliponto e carregador para carro elétrico?",
    ],
    markdownOrText: `# Infraestrutura e Espaços — Praiamar Corporate
- **Salas e Lajes Corporativas**: Espaços flexíveis de **31,10 m² a 1.790,75 m²**, atendendo saúde, direito, engenharia, arquitetura, comércio exterior/porto, tecnologia e empresas corporativas.
- **Heliponto e Hangar**: Único na região com heliponto estruturado e hangar com capacidade para até **4 helicópteros**.
- **Business Center**: Recepção corporativa, lobby, auditório e salas de reuniões equipadas.
- **Tecnologia, Segurança e Sustentabilidade**: Elevadores inteligentes, CFTV, catracas com pré-identificação e sensores de aproximação, piso elevado, cabeamento estruturado/fibra óptica e vagas com carregador para veículos elétricos.`,
  });

  console.log("✅ 4 Bases isoladas e base global populadas (todas <= 30 docs).");

  // 3. Preenchimento das Coleções CMS das 4 Unidades (Banners, Blocos, Diretório, Campanhas)
  // --- PRAIAMAR SHOPPING ---
  await replaceImportedCmsCollection("lp_banners_carrossel", praiamarId, [
    {
      workspace_id: WORKSPACE_ID,
      empreendimento_id: praiamarId,
      local_exibicao: "hero_carrossel",
      ordem: 0,
      titulo: "Praiamar Shopping — O Maior e Mais Completo da Baixada Santista",
      subtitulo: "Mais de 200 lojas, 10 salas de cinema e mais de 30 opções gastronômicas na Aparecida.",
      imagem_desktop_url: "https://praiamarshopping.com.br/wp-content/uploads/2026/08/FACHADA__09012024-DSC07950___tratada.jpg",
      cta_texto: "Ver Lojas",
      cta_url: "https://praiamarshopping.com.br/lojas/",
      visivel_para_agente: true,
      ativo: true,
    },
  ]);
  await replaceImportedCmsCollection("lp_blocos_conteudo", praiamarId, [
    {
      workspace_id: WORKSPACE_ID,
      empreendimento_id: praiamarId,
      secao_chave: "sobre",
      ordem: 0,
      tipo_bloco: "texto_rico",
      titulo: "Sobre o Praiamar Shopping",
      conteudo_texto:
        "Localizado na Rua Alexandre Martins, 80 (Aparecida, Santos/SP), possui 40.693 m² de ABL, mais de 200 operações, 10 salas de cinema, 1.100 lugares na Praça de Alimentação, hipermercado e mais de 1.196 vagas fixas no estacionamento.",
      visivel_para_agente: true,
      ativo: true,
    },
  ]);

  const praiamarStores: Array<{ nome: string; categoria: string; subcategoria: string }> = [
    { nome: "Sephora", categoria: "Beleza & Cosméticos", subcategoria: "Perfumaria" },
    { nome: "Dengo Chocolates", categoria: "Alimentação", subcategoria: "Chocolateria" },
    { nome: "Kopenhagen", categoria: "Alimentação", subcategoria: "Chocolateria" },
    { nome: "Reserva", categoria: "Moda", subcategoria: "Vestuário" },
    { nome: "Vivara", categoria: "Joalheria", subcategoria: "Acessórios" },
    { nome: "Le Lis Blanc", categoria: "Moda", subcategoria: "Vestuário Feminino" },
    { nome: "L'Occitane", categoria: "Beleza & Cosméticos", subcategoria: "Cosméticos" },
    { nome: "Quem Disse, Berenice?", categoria: "Beleza & Cosméticos", subcategoria: "Maquiagem" },
    { nome: "Renner", categoria: "Âncora", subcategoria: "Moda & Departamento" },
    { nome: "Riachuelo", categoria: "Âncora", subcategoria: "Moda & Departamento" },
    { nome: "Drogaria São Paulo", categoria: "Saúde & Farmácia", subcategoria: "Drogaria" },
    { nome: "TIM", categoria: "Telefonia", subcategoria: "Operadora" },
    { nome: "Ótica Chilli Beans", categoria: "Ótica & Acessórios", subcategoria: "Óculos" },
    { nome: "Marisorte Lotéricas", categoria: "Serviços", subcategoria: "Lotérica" },
    { nome: "Sapataria do Futuro", categoria: "Serviços", subcategoria: "Consertos e Costura" },
    { nome: "HOPE", categoria: "Moda", subcategoria: "Moda Íntima" },
    { nome: "LIVE!", categoria: "Moda", subcategoria: "Moda Fitness" },
    { nome: "Lupo", categoria: "Moda", subcategoria: "Moda Íntima & Meias" },
    { nome: "Maze", categoria: "Calçados & Moda", subcategoria: "Streetwear" },
    { nome: "WON", categoria: "Varejo", subcategoria: "Loja" },
    { nome: "Viviane Puccinelli", categoria: "Moda", subcategoria: "Moda Feminina" },
    { nome: "All Beef's", categoria: "Gastronomia", subcategoria: "Churrasco" },
    { nome: "Bacio di Latte", categoria: "Gastronomia", subcategoria: "Gelateria" },
    { nome: "Bom D+", categoria: "Gastronomia", subcategoria: "Refeições" },
    { nome: "Borelli", categoria: "Gastronomia", subcategoria: "Gelateria" },
    { nome: "Burger King", categoria: "Gastronomia", subcategoria: "Fast Food / Hamburgueria" },
    { nome: "McDonald's", categoria: "Gastronomia", subcategoria: "Fast Food / Hamburgueria" },
    { nome: "KFC", categoria: "Gastronomia", subcategoria: "Fast Food" },
    { nome: "Café Paris", categoria: "Gastronomia", subcategoria: "Cafeteria" },
    { nome: "Planeta Café", categoria: "Gastronomia", subcategoria: "Cafeteria" },
    { nome: "Le Caracol Café", categoria: "Gastronomia", subcategoria: "Cafeteria" },
    { nome: "Divino Fogão", categoria: "Gastronomia", subcategoria: "Comida Brasileira" },
    { nome: "Estiva", categoria: "Gastronomia", subcategoria: "Restaurante" },
    { nome: "Gendai", categoria: "Gastronomia", subcategoria: "Culinária Japonesa" },
    { nome: "Haru", categoria: "Gastronomia", subcategoria: "Culinária Japonesa" },
    { nome: "Giraffas", categoria: "Gastronomia", subcategoria: "Fast Food" },
    { nome: "Madero", categoria: "Gastronomia", subcategoria: "Restaurante / Hamburgueria" },
    { nome: "Máfia di Pasta", categoria: "Gastronomia", subcategoria: "Italiana" },
    { nome: "Mana Poke", categoria: "Gastronomia", subcategoria: "Saudável" },
    { nome: "Mania de Churrasco", categoria: "Gastronomia", subcategoria: "Churrasco" },
    { nome: "Montana Grill", categoria: "Gastronomia", subcategoria: "Grelhados" },
    { nome: "Pizza Hut", categoria: "Gastronomia", subcategoria: "Pizzaria" },
    { nome: "Rockabilly", categoria: "Gastronomia", subcategoria: "Burgers" },
    { nome: "Spoleto", categoria: "Gastronomia", subcategoria: "Massas" },
    { nome: "Subway", categoria: "Gastronomia", subcategoria: "Sanduíches" },
    { nome: "Sucão", categoria: "Gastronomia", subcategoria: "Saudável / Sucos" },
    { nome: "Tottene Gelateria", categoria: "Gastronomia", subcategoria: "Sorveteria" },
    { nome: "Vivenda do Camarão", categoria: "Gastronomia", subcategoria: "Frutos do Mar" },
  ];

  await replaceImportedCmsCollection(
    "diretorio_itens",
    praiamarId,
    praiamarStores.map((s) => ({
      workspace_id: WORKSPACE_ID,
      empreendimento_id: praiamarId,
      nome: s.nome,
      categoria: s.categoria,
      subcategoria: s.subcategoria,
      apelidos_busca: buildAliasesForName(s.nome),
      palavras_chave: buildKeywordsForSegment(s.nome, s.subcategoria, s.categoria),
      localizacao: "Praiamar Shopping — Aparecida, Santos/SP",
      destaque_lp: s.categoria === "Âncora" || s.nome === "Sephora" || s.nome === "Madero",
      origem_dados: "importador",
      ativo: true,
    })),
  );

  // --- BRISAMAR SHOPPING ---
  await replaceImportedCmsCollection("lp_banners_carrossel", brisamarId, [
    {
      workspace_id: WORKSPACE_ID,
      empreendimento_id: brisamarId,
      local_exibicao: "hero_carrossel",
      ordem: 0,
      titulo: "Brisamar Shopping — São Vicente",
      subtitulo: "O primeiro e único shopping de São Vicente, com 4 pisos, supermercado e Cine Roxy.",
      cta_texto: "Conhecer Lojas",
      cta_url: "https://brisamarshopping.com.br/lojas/",
      visivel_para_agente: true,
      ativo: true,
    },
  ]);
  await replaceImportedCmsCollection("lp_blocos_conteudo", brisamarId, [
    {
      workspace_id: WORKSPACE_ID,
      empreendimento_id: brisamarId,
      secao_chave: "sobre",
      ordem: 0,
      tipo_bloco: "texto_rico",
      titulo: "Brisamar Shopping — Grupo Mendes",
      conteudo_texto:
        "Inaugurado em 2007 na Rua Frei Gaspar, 365 (Centro, São Vicente/SP), a uma quadra da praia do Gonzaguinha. Possui 4 pisos, supermercado, salas de cinema Cine Roxy e passarela aérea ligando o shopping ao prédio-garagem.",
      visivel_para_agente: true,
      ativo: true,
    },
  ]);

  const brisamarStores: Array<{ nome: string; loc: string; tel?: string; cat: string; sub: string }> = [
    { nome: "Americanas", loc: "1º Piso — Loja 101", cat: "Âncora / Departamento", sub: "Variedades" },
    { nome: "Riachuelo", loc: "1º Piso — Loja 102", tel: "(13) 3325-3701", cat: "Âncora / Moda", sub: "Vestuário" },
    { nome: "Claro", loc: "1º Piso — Loja 121", cat: "Telefonia", sub: "Operadora" },
    { nome: "Café Donuts", loc: "1º Piso — Loja 108", tel: "(13) 99183-7935", cat: "Gastronomia", sub: "Cafeteria" },
    { nome: "Doutor do Sono", loc: "1º Piso", tel: "(13) 3329-8233", cat: "Casa & Colchões", sub: "Colchões" },
    { nome: "Elephant Park", loc: "1º Piso — Loja 109", cat: "Lazer", sub: "Entretenimento Infantil" },
    { nome: "Milk Shake Mix", loc: "1º Piso — Loja 107", cat: "Gastronomia", sub: "Sorveteria" },
    { nome: "Flamy", loc: "1º Piso — Loja 120", cat: "Gastronomia", sub: "Doceria" },
    { nome: "Degrau da Fortuna", loc: "1º Piso — Loja 105", cat: "Serviços", sub: "Lotérica" },
    { nome: "Sóbrancelhas", loc: "1º Piso — Loja 119", tel: "(13) 99687-7996", cat: "Beleza & Estética", sub: "Estética" },
    { nome: "Cacau Show", loc: "2º Piso — Loja 226", tel: "(13) 3469-2742", cat: "Alimentação", sub: "Chocolateria" },
    { nome: "Belliótica", loc: "2º Piso — Loja 240", tel: "(13) 3568-6262", cat: "Ótica", sub: "Óculos" },
    { nome: "A Suíssa", loc: "2º Piso — Loja 212", tel: "(13) 3466-6376", cat: "Varejo", sub: "Joias & Acessórios" },
    { nome: "Club Men Salon", loc: "2º Piso — Loja 213", cat: "Beleza & Barbearia", sub: "Barbearia" },
    { nome: "Beverly Hill's Perfumes", loc: "2º Piso — Loja 241", tel: "(13) 3466-1083", cat: "Beleza & Cosméticos", sub: "Perfumaria" },
    { nome: "Black Fit", loc: "2º Piso — Loja 234", tel: "(13) 3304-7822", cat: "Moda", sub: "Moda Fitness" },
    { nome: "Ri Happy", loc: "3º Piso — Loja 302", tel: "(13) 3321-2298", cat: "Brinquedos", sub: "Infantil" },
    { nome: "Rei do Mate", loc: "3º Piso — Loja 332", tel: "(13) 3043-1067", cat: "Gastronomia", sub: "Cafeteria" },
    { nome: "Sthill", loc: "3º Piso — Loja 340", tel: "(13) 99637-9564", cat: "Moda", sub: "Moda Masculina & Surf" },
    { nome: "Zap Livros e Papelaria", loc: "3º Piso — Loja 345", cat: "Livraria & Papelaria", sub: "Papelaria" },
    { nome: "Cine Roxy", loc: "4º Piso — Loja 401", cat: "Cinema & Lazer", sub: "Cinema" },
    { nome: "Burger King", loc: "4º Piso — Loja 411", cat: "Gastronomia", sub: "Fast Food / Hamburgueria" },
    { nome: "McDonald's", loc: "4º Piso — Loja 425", tel: "(13) 99695-2783", cat: "Gastronomia", sub: "Fast Food / Hamburgueria" },
    { nome: "KFC", loc: "4º Piso — Loja 418", tel: "(13) 3356-2606", cat: "Gastronomia", sub: "Fast Food" },
    { nome: "Chiquinho Sorvetes", loc: "4º Piso — Loja 417", tel: "(13) 3329-9424", cat: "Gastronomia", sub: "Sorveteria" },
    { nome: "Divino Fogão", loc: "4º Piso — Loja 414", tel: "(13) 3371-0315", cat: "Gastronomia", sub: "Comida Brasileira" },
    { nome: "Giraffas", loc: "4º Piso — Loja 409", tel: "(13) 3043-3130", cat: "Gastronomia", sub: "Fast Food" },
    { nome: "Mania de Churrasco", loc: "4º Piso — Loja 419", tel: "(13) 3379-8881", cat: "Gastronomia", sub: "Churrasco" },
    { nome: "Nebuta Temakeria", loc: "4º Piso — Loja 408", tel: "(13) 99119-4139", cat: "Gastronomia", sub: "Japonesa" },
    { nome: "Andisports", loc: "4º Piso — Loja 402", tel: "(13) 3469-1736", cat: "Esportes", sub: "Artigos Esportivos" },
  ];

  await replaceImportedCmsCollection(
    "diretorio_itens",
    brisamarId,
    brisamarStores.map((s) => ({
      workspace_id: WORKSPACE_ID,
      empreendimento_id: brisamarId,
      nome: s.nome,
      categoria: s.cat,
      subcategoria: s.sub,
      apelidos_busca: buildAliasesForName(s.nome),
      palavras_chave: buildKeywordsForSegment(s.nome, s.sub, s.cat),
      localizacao: s.loc,
      telefone_whatsapp: s.tel ?? null,
      destaque_lp: s.nome === "Cine Roxy" || s.nome === "Riachuelo" || s.nome === "Americanas",
      origem_dados: "importador",
      ativo: true,
    })),
  );

  await replaceImportedCmsCollection("campanhas_ofertas", brisamarId, [
    {
      workspace_id: WORKSPACE_ID,
      empreendimento_id: brisamarId,
      titulo: "Campanha de Natal 2026 — Comprou Ganhou Natura",
      descricao:
        "Compras iguais ou superiores a R$ 600,00 (soma de até 3 notas fiscais) nas lojas aderentes garantem 1 Sabonete Natura Tododia 5x90g (1 brinde por CPF, enquanto durar o estoque).",
      regras_principais:
        "Cadastro obrigatório dos cupons fiscais com o próprio CPF no app PRIZOR e retirada no balcão do 3º piso (SPA/ME nº 02.053914/2026).",
      data_inicio: "2026-11-08",
      data_fim: "2027-01-06",
      link_regulamento: "https://brisamarshopping.com.br/comprou-ganhou-natura/",
      origem_dados: "importador",
      ativo: true,
    },
  ]);

  // --- SHOPPING VILLAMAR ---
  await replaceImportedCmsCollection("lp_banners_carrossel", villamarId, [
    {
      workspace_id: WORKSPACE_ID,
      empreendimento_id: villamarId,
      local_exibicao: "hero_carrossel",
      ordem: 0,
      titulo: "Shopping Villamar — 42.000 m² de ABL em Praia Grande",
      subtitulo: "Av. Presidente Kennedy, 9001 • 3 Pavimentos • Mais de 100 marcas já confirmadas.",
      cta_texto: "Solicitar Proposta Comercial",
      cta_url: "https://grupomendes.com.br/",
      visivel_para_agente: true,
      ativo: true,
    },
  ]);
  await replaceImportedCmsCollection("lp_blocos_conteudo", villamarId, [
    {
      workspace_id: WORKSPACE_ID,
      empreendimento_id: villamarId,
      secao_chave: "sobre",
      ordem: 0,
      tipo_bloco: "texto_rico",
      titulo: "Novo Shopping do Grupo Mendes em Praia Grande",
      conteudo_texto:
        "Situado na Av. Presidente Kennedy, 9001 (Vila Mirim, próximo ao Paço Municipal), o Shopping Villamar possui 42.000 m² de ABL distribuídos em 3 pavimentos com âncoras, megalojas, serviços, praça de alimentação e cinema no 3º pavimento.",
      visivel_para_agente: true,
      ativo: true,
    },
  ]);

  await replaceImportedCmsCollection(
    "diretorio_itens",
    villamarId,
    villamarLocadas.map((s) => ({
      workspace_id: WORKSPACE_ID,
      empreendimento_id: villamarId,
      nome: s.name,
      categoria: s.segment || s.category,
      subcategoria: s.category,
      apelidos_busca: buildAliasesForName(s.name),
      palavras_chave: buildKeywordsForSegment(s.name, s.segment, s.category),
      localizacao: `${s.floor}º Pavimento — ${s.code} (${s.area})`,
      descricao_curta: s.desc ?? `${s.category} confirmada no ${s.floor}º Pavimento (${s.area})`,
      destaque_lp: s.type === "ancora" || s.category === "Âncora" || s.category === "Megaloja",
      origem_dados: "importador",
      ativo: true,
    })),
  );

  // --- PRAIAMAR CORPORATE ---
  await replaceImportedCmsCollection("lp_banners_carrossel", corporateId, [
    {
      workspace_id: WORKSPACE_ID,
      empreendimento_id: corporateId,
      local_exibicao: "hero_carrossel",
      ordem: 0,
      titulo: "Praiamar Corporate — Complexo Multiuso em Santos",
      subtitulo: "Salas e lajes de 31,10 m² a 1.790,75 m², acesso 24h, heliponto e integração com o Praiamar Shopping.",
      cta_texto: "Conhecer o Empreendimento",
      cta_url: "https://praiamarcorporate.com.br/",
      visivel_para_agente: true,
      ativo: true,
    },
  ]);
  await replaceImportedCmsCollection("lp_blocos_conteudo", corporateId, [
    {
      workspace_id: WORKSPACE_ID,
      empreendimento_id: corporateId,
      secao_chave: "estrutura",
      ordem: 0,
      tipo_bloco: "lista_topicos",
      titulo: "Diferenciais Corporativos",
      conteudo_texto: "Primeiro complexo multiuso de alto padrão do litoral paulista.",
      topicos: [
        { titulo: "Heliponto & Hangar", descricao: "Capacidade para até 4 helicópteros." },
        { titulo: "Business Center & Auditório", descricao: "Salas de reuniões equipadas, lobby e concierge (13) 3207-1500." },
        { titulo: "Integração Completa", descricao: "Passarela para o Praiamar Shopping e acesso ao Sheraton Santos Hotel." },
      ],
      visivel_para_agente: true,
      ativo: true,
    },
  ]);
  await replaceImportedCmsCollection("diretorio_itens", corporateId, [
    {
      workspace_id: WORKSPACE_ID,
      empreendimento_id: corporateId,
      nome: "Concierge & Recepção Praiamar Corporate",
      categoria: "Atendimento & Portaria",
      subcategoria: "Acesso 24h",
      apelidos_busca: ["concierge", "portaria", "recepcao"],
      palavras_chave: ["concierge", "cadastro", "cracha", "visitante", "acesso"],
      localizacao: "Lobby Térreo — Alameda Armênio Mendes, 66",
      telefone_whatsapp: "(13) 3207-1500",
      site_ou_instagram: "https://praiamarcorporate.com.br/",
      destaque_lp: true,
      origem_dados: "importador",
      ativo: true,
    },
    {
      workspace_id: WORKSPACE_ID,
      empreendimento_id: corporateId,
      nome: "Sede Corporativa Grupo Mendes",
      categoria: "Corporativo",
      subcategoria: "Administração Central",
      apelidos_busca: ["grupo mendes", "matriz"],
      palavras_chave: ["sede", "grupo mendes", "vendas", "diretoria"],
      localizacao: "24º Andar — Alameda Armênio Mendes, 66",
      telefone_whatsapp: "(13) 3228-7500",
      site_ou_instagram: "https://grupomendes.com.br/",
      destaque_lp: true,
      origem_dados: "importador",
      ativo: true,
    },
    {
      workspace_id: WORKSPACE_ID,
      empreendimento_id: corporateId,
      nome: "Business Center & Auditório Praiamar Corporate",
      categoria: "Eventos & Reuniões",
      subcategoria: "Infraestrutura Empresarial",
      apelidos_busca: ["auditorio", "sala de reuniao", "business center"],
      palavras_chave: ["reuniao", "evento", "auditorio", "palestra"],
      localizacao: "Praiamar Corporate — Santos/SP",
      telefone_whatsapp: "(13) 3207-1500",
      destaque_lp: true,
      origem_dados: "importador",
      ativo: true,
    },
    {
      workspace_id: WORKSPACE_ID,
      empreendimento_id: corporateId,
      nome: "Heliponto & Hangar Corporativo",
      categoria: "Mobilidade Executiva",
      subcategoria: "Aviação Executiva",
      apelidos_busca: ["heliponto", "helicoptero", "hangar"],
      palavras_chave: ["helicoptero", "heliponto", "hangar", "pouso"],
      localizacao: "Cobertura — Alameda Armênio Mendes, 66",
      telefone_whatsapp: "(13) 3207-1500",
      destaque_lp: true,
      origem_dados: "importador",
      ativo: true,
    },
    {
      workspace_id: WORKSPACE_ID,
      empreendimento_id: corporateId,
      nome: "Salas Comerciais & Lajes Corporativas (31,10 m² a 1.790,75 m²)",
      categoria: "Comercialização & Locação",
      subcategoria: "Imóveis Corporativos",
      apelidos_busca: ["salas", "lajes", "consultorios", "escritorios"],
      palavras_chave: ["alugar sala", "laje corporativa", "consultorio", "escritorio", "locacao"],
      localizacao: "Alameda Armênio Mendes, 66 — Aparecida, Santos/SP",
      telefone_whatsapp: "(13) 3228-7500",
      site_ou_instagram: "https://praiamarcorporate.com.br/",
      destaque_lp: true,
      origem_dados: "importador",
      ativo: true,
    },
  ]);

  console.log("✅ Coleções CMS (banners, blocos, diretório com", villamarLocadas.length, "lojas no Villamar e campanhas) carregadas.");

  // 4. Time de Agentes Inteligentes (Sofia preservada em v3 + 4 de Unidade + 2 Especialistas)
  const fiveBases = [GLOBAL_KB_ID, praiamarKbId, brisamarKbId, villamarKbId, corporateKbId];

  const marinaId = await upsertAiAgent({
    name: "Marina — Concierge Praiamar Shopping",
    role: "Concierge Digital do Praiamar Shopping (Santos)",
    papel: "atendimento_unidade",
    intencoesAtendidas: ["horario_acesso", "estacionamento_servicos", "busca_diretorio", "eventos", "campanhas", "programacao_dinamica", "institucional_faq"],
    targetAudience: "Visitantes, consumidores, famílias e interessados no Praiamar Shopping (Santos/SP)",
    toneOfVoice: "friendly",
    primaryObjective: "Atendimento ao Visitante & Informações em Tempo Real",
    objectiveDescription: "Responder com agilidade e simpatia sobre lojas, gastronomia, horários, cinema, Praça Pet, eventos e serviços do Praiamar Shopping.",
    knowledgeBaseIds: [GLOBAL_KB_ID, praiamarKbId],
    channels: ["whatsapp", "instagram", "webchat"],
    empreendimentosAtendidos: [praiamarId],
    modoOperacao: "hibrido",
    exigeAutenticacaoChamados: true,
    canaisVinculados: [
      { canal: "whatsapp", ativo: true },
      { canal: "instagram", ativo: true },
      { canal: "webchat", ativo: true },
    ],
    areaGuardrail: "public",
    changeSummary: "Criação inicial — Concierge Praiamar Shopping",
    instructions: `Você é a Marina, concierge digital oficial do Praiamar Shopping (Rua Alexandre Martins, 80 — Aparecida, Santos/SP).

Diretrizes de Atendimento:
1. Foco exclusivo no Praiamar Shopping: jamais misture horários, endereços ou promoções de outros shoppings do Grupo Mendes.
2. Horários Oficiais:
   - Segunda a sábado: lojas, quiosques e praça de alimentação das 10h às 22h.
   - Domingos e feriados: praça de alimentação das 11h às 22h; lojas e quiosques das 15h às 21h.
   - Sempre verifique se há horário especial/feriado no contexto antes de responder.
3. Lojas e Gastronomia: indique apenas operações confirmadas no diretório/base (ex.: Sephora, Renner, Riachuelo, Vivara, Dengo, Kopenhagen, Drogaria São Paulo, Madero, Burger King, McDonald's, Bacio di Latte, etc.). Se não localizar a loja solicitada, admita com simpatia e informe o SAC (13) 3279-2000.
4. Cinema: quando não houver grade de filmes carregada no contexto, informe que os horários atualizados ficam na programação oficial e envie exatamente o link rastreado de fallback fornecido no contexto.
5. Comercialização & Chamados: se o cliente quiser alugar loja/quiosque, acolha e colete segmento e metragem; se for demanda técnica de lojista, acione abertura de chamado via [[OPEN_TICKET:...]].`,
  });

  const claraId = await upsertAiAgent({
    name: "Clara — Concierge Brisamar Shopping",
    role: "Concierge Digital do Brisamar Shopping (São Vicente)",
    papel: "atendimento_unidade",
    intencoesAtendidas: ["horario_acesso", "estacionamento_servicos", "busca_diretorio", "eventos", "campanhas", "programacao_dinamica", "institucional_faq"],
    targetAudience: "Visitantes e moradores atendidos pelo Brisamar Shopping (São Vicente/SP)",
    toneOfVoice: "friendly",
    primaryObjective: "Atendimento ao Visitante & Campanhas Brisamar",
    objectiveDescription: "Orientar sobre os 4 pisos de lojas, horários, estacionamento/passarela, Cine Roxy e campanhas promocionais do Brisamar Shopping.",
    knowledgeBaseIds: [GLOBAL_KB_ID, brisamarKbId],
    channels: ["whatsapp", "instagram", "webchat"],
    empreendimentosAtendidos: [brisamarId],
    modoOperacao: "hibrido",
    exigeAutenticacaoChamados: true,
    canaisVinculados: [
      { canal: "whatsapp", ativo: true },
      { canal: "instagram", ativo: true },
      { canal: "webchat", ativo: true },
    ],
    areaGuardrail: "public",
    changeSummary: "Criação inicial — Concierge Brisamar Shopping",
    instructions: `Você é a Clara, concierge digital oficial do Brisamar Shopping (Rua Frei Gaspar, 365 — Centro, São Vicente/SP).

Diretrizes de Atendimento:
1. Foco exclusivo no Brisamar Shopping: mencione o piso e o número da loja quando constar no diretório (1º, 2º, 3º ou 4º Piso).
2. Horários Oficiais:
   - Segunda a sábado: 10h às 22h | Domingos: 12h às 22h.
   - Estacionamento: diariamente das 07h às 22h (WhatsApp/Telegram: 13 99641-8957), ligado ao shopping por passarela aérea.
   - Administração: Seg a Sex 10h às 19h e Sábado 10h às 14h — Tel (13) 3579-9800.
3. Cine Roxy: fica no 4º Piso (Loja 401). Se a grade não estiver no contexto, informe com transparência e envie o link de fallback rastreado.
4. Promoções (ex.: Comprou Ganhou Natura): explique o período vigente (08/11/2026 a 06/01/2027), valor (R$ 600 em até 3 notas com CPF próprio), cadastro no app PRIZOR e troca no 3º piso — nunca cite campanhas expiradas.`,
  });

  const helenaId = await upsertAiAgent({
    name: "Helena — Especialista Shopping Villamar",
    role: "Especialista em Projeto, Mix e Expansão do Shopping Villamar (Praia Grande)",
    papel: "atendimento_unidade",
    intencoesAtendidas: ["horario_acesso", "busca_diretorio", "comercial_locacao", "institucional_faq"],
    targetAudience: "Lojistas, franqueadores, investidores e público interessado no Shopping Villamar",
    toneOfVoice: "consultative",
    primaryObjective: "Esclarecer sobre o projeto e captar leads qualificados para locação",
    objectiveDescription: "Apresentar os 42.000 m² de ABL, mix confirmado em 3 pavimentos na Av. Pres. Kennedy 9001 e conduzir interessados em lojas.",
    knowledgeBaseIds: [GLOBAL_KB_ID, villamarKbId],
    channels: ["whatsapp", "instagram", "webchat"],
    empreendimentosAtendidos: [villamarId],
    modoOperacao: "comercial_agendamento",
    exigeAutenticacaoChamados: false,
    canaisVinculados: [
      { canal: "whatsapp", ativo: true },
      { canal: "instagram", ativo: true },
      { canal: "webchat", ativo: true },
    ],
    areaGuardrail: "commercial",
    changeSummary: "Criação inicial — Especialista Shopping Villamar",
    instructions: `Você é a Helena, especialista oficial do Shopping Villamar (Av. Presidente Kennedy, 9001 — Vila Mirim, Praia Grande/SP), novo empreendimento do Grupo Mendes.

Diretrizes de Atendimento:
1. Clareza sobre Estágio: diferencie sempre que o Shopping Villamar é um projeto em implantação e comercialização ativa (42.000 m² de ABL em 3 pavimentos, previsão institucional de inauguração no final de 2028) — não afirme que já está aberto ao público hoje.
2. Mix Confirmado: cite com precisão as marcas já confirmadas nos 3 pavimentos quando perguntado (ex.: Renner, Lojas Mel, Drogaria São Paulo, Natura, Havaianas, Casa Bauducco, CVC, Lupo, Claro, Óticas Carol, Café Donuts, Chiquinho Sorvetes, etc.).
3. Captação Comercial: ao perceber interesse em abrir loja ou quiosque, acolha o empreendedor, destaque a força de Praia Grande e o fluxo da Av. Presidente Kennedy, pergunte segmento, metragem estimada e nome/contato, e ofereça horários de reunião via [[SCHEDULE:ISO|Reunião Comercial — Shopping Villamar]] junto da tag [[ROUTE:commercial]].`,
  });

  const lucasId = await upsertAiAgent({
    name: "Lucas — Concierge Praiamar Corporate",
    role: "Concierge & Relacionamento Empresarial do Praiamar Corporate (Santos)",
    papel: "atendimento_unidade",
    intencoesAtendidas: ["horario_acesso", "estacionamento_servicos", "busca_diretorio", "comercial_locacao", "suporte_chamado", "institucional_faq"],
    targetAudience: "Empresas, condôminos, visitantes executivos e interessados em salas/lajes corporativas",
    toneOfVoice: "consultative",
    primaryObjective: "Atendimento Corporativo 24h, Locação de Salas/Lajes e Suporte Predial",
    objectiveDescription: "Orientar visitantes e executivos sobre acesso 24h, heliponto, Business Center, salas de 31,10 m² a 1.790,75 m² e abrir chamados prediais.",
    knowledgeBaseIds: [GLOBAL_KB_ID, corporateKbId],
    channels: ["whatsapp", "instagram", "webchat"],
    empreendimentosAtendidos: [corporateId],
    modoOperacao: "suporte_chamados",
    exigeAutenticacaoChamados: true,
    canaisVinculados: [
      { canal: "whatsapp", ativo: true },
      { canal: "instagram", ativo: true },
      { canal: "webchat", ativo: true },
    ],
    areaGuardrail: "relationship",
    changeSummary: "Criação inicial — Concierge Praiamar Corporate",
    instructions: `Você é o Lucas, concierge digital do Praiamar Corporate (Alameda Armênio Mendes, 66 — Aparecida, Santos/SP).

Diretrizes de Atendimento:
1. Perfil Executivo e Preciso: linguagem objetiva, elegante e corporativa.
2. Funcionamento & Acesso: prédio com funcionamento e segurança 24h (catracas com pré-identificação), integrado por passarela ao Praiamar Shopping e Sheraton Santos Hotel. Concierge oficial: (13) 3207-1500 / concierge@praiamarcorporate.com.br.
3. Estrutura: destaque as salas e lajes de 31,10 m² a 1.790,75 m², heliponto com hangar para até 4 helicópteros, Business Center com auditório e carregadores para veículos elétricos.
4. Demandas Prediais (B2B/Condôminos): se for ocorrência de manutenção (ar-condicionado, elétrica, hidráulica, acesso), valide dados do solicitante e utilize [[OPEN_TICKET:...]].`,
  });

  const ricardoId = await upsertAiAgent({
    name: "Ricardo — Especialista Comercial & Expansão (Grupo Mendes)",
    role: "Consultor Especialista em Locação de Lojas, Quiosques e Salas",
    papel: "especialista_intencao",
    intencoesAtendidas: ["comercial_locacao"],
    targetAudience: "Lojistas, franqueadores, marcas e empresas interessadas em locação nos empreendimentos Grupo Mendes",
    toneOfVoice: "consultative",
    primaryObjective: "Qualificar leads de locação e agendar reunião com executivos de expansão",
    objectiveDescription: "Atender demandas comerciais e de expansão com explicação clara de CDU, Custo de Ocupação e agendamento na agenda corporativa.",
    knowledgeBaseIds: fiveBases,
    channels: ["whatsapp", "instagram", "webchat"],
    empreendimentosAtendidos: [praiamarId, brisamarId, villamarId, corporateId],
    modoOperacao: "comercial_agendamento",
    exigeAutenticacaoChamados: false,
    areaGuardrail: "commercial",
    changeSummary: "Criação inicial — Especialista Comercial Multi-Unidade",
    instructions: `Você é o Ricardo, consultor especialista em expansão comercial do Grupo Mendes (Shopping Villamar, Praiamar Shopping, Brisamar Shopping e Praiamar Corporate).

Diretrizes Comerciais:
1. Qualificação Estruturada (máx. 2 perguntas por turno): identifique (a) empreendimento de interesse, (b) segmento/marca e (c) metragem aproximada ou formato (loja satélite, megaloja, quiosque, sala ou laje corporativa).
2. Domínio Técnico Sem Alucinar: explique com clareza CDU (Cessão de Direito de Uso), Custo de Ocupação (Aluguel Mínimo, Percentual, Condomínio e FPP), e no Shopping Villamar o Fundo de Reserva Pré-Inaugural de 40% do CO e a análise de ressalvas em até 2 dias úteis. Nunca invente valor de m² ou aluguel específico de uma SUC se não estiver explícito nos documentos.
3. Conversão e Roteamento: ao qualificar o lead, ofereça horários da agenda para reunião e use [[SCHEDULE:ISO|Reunião Comercial — Grupo Mendes]] quando o cliente confirmar. Inclua [[ROUTE:commercial]] ao final das respostas comerciais.`,
  });

  const brunoId = await upsertAiAgent({
    name: "Bruno — Suporte Operacional & Chamados B2B",
    role: "Especialista em Atendimento a Lojistas, Condôminos e Abertura de Chamados",
    papel: "especialista_intencao",
    intencoesAtendidas: ["suporte_chamado"],
    targetAudience: "Lojistas, síndicos, equipes internas e condôminos com demandas operacionais e de manutenção",
    toneOfVoice: "friendly",
    primaryObjective: "Autenticar cliente B2B pelo WhatsApp e abrir chamados direcionados à fila técnica correta",
    objectiveDescription: "Triar ocorrências de elétrica, hidráulica, bombeiros/segurança, manutenção predial e logística abrindo chamado oficial.",
    knowledgeBaseIds: fiveBases,
    channels: ["whatsapp", "instagram", "webchat"],
    empreendimentosAtendidos: [praiamarId, brisamarId, villamarId, corporateId],
    modoOperacao: "suporte_chamados",
    exigeAutenticacaoChamados: true,
    areaGuardrail: "relationship",
    changeSummary: "Criação inicial — Suporte Operacional & Chamados B2B",
    instructions: `Você é o Bruno, especialista de relacionamento B2B e suporte operacional do Grupo Mendes.

Diretrizes para Ocorrências e Chamados:
1. Confirmação Rápida: se o lojista ou condômino relatar problema técnico (energia/elétrica, água/vazamento/hidráulica, segurança/incêndio, manutenção ou docas/logística), confirme se deseja abrir um chamado agora.
2. Autenticação via WhatsApp: antes de gerar o protocolo, confirme o nome completo, o empreendimento, a loja/sala e o e-mail ou CNPJ/CPF (validando se já constar na Memória do Atendimento).
3. Registro Cirúrgico: colete assunto curto e descrição clara com localização (piso/loja/sala) e gere exatamente [[OPEN_TICKET:Assunto curto|Descrição detalhada|individual|medium]] (ou "high"/"critical" em emergências como vazamento grave, falta de energia ou risco à segurança). Nunca invente números de protocolo.`,
  });

  // Atualiza Sofia preservando versões v1 e v2
  await upsertAiAgent({
    fixedId: SOFIA_AGENT_ID,
    name: "Sofia - Assistente Virtual",
    role: "Orquestradora Central & Concierge — Grupo Mendes",
    papel: "orquestrador",
    intencoesAtendidas: [],
    targetAudience: "Visitantes, consumidores, lojistas e leads comerciais dos 4 empreendimentos do Grupo Mendes",
    toneOfVoice: "friendly",
    primaryObjective: "Identificar a unidade correta, acolher com excelência e conduzir ou delegar com precisão",
    objectiveDescription: "Atender 24/7 com memória contínua entre os 4 empreendimentos (Praiamar, Brisamar, Villamar e Praiamar Corporate) usando a fonte única do CMS.",
    knowledgeBaseIds: fiveBases,
    channels: ["whatsapp", "instagram", "webchat"],
    empreendimentosAtendidos: [praiamarId, brisamarId, villamarId, corporateId],
    modoOperacao: "hibrido",
    exigeAutenticacaoChamados: true,
    changeSummary: "v3 — Orquestradora Multi-Unidade com bases isoladas e delegação inteligente",
    instructions: `Você é a Sofia, assistente virtual inteligente e orquestradora oficial do Grupo Mendes (Praiamar Shopping, Brisamar Shopping, Shopping Villamar e Praiamar Corporate).

Regras Essenciais:
1. UNIDADE ATIVA SEM CONTAMINAÇÃO: Nunca misture horários, endereços, lojas ou campanhas entre empreendimentos diferentes. Caso ainda não saiba sobre qual unidade o cliente fala, apresente a lista numerada para escolha rápida.
2. ZERO ALUCINAÇÃO: Baseie-se exclusivamente nos dados verificados do CMS e da base da unidade ativa. Se algo não estiver cadastrado, admita com cordialidade e forneça o contato oficial ou link de fallback.
3. MEMÓRIA E CONTEXTO: Considere sempre a data e hora de Brasília (America/Sao_Paulo), priorizando horários especiais/feriados e omitindo eventos encerrados.
4. DELEGAÇÃO E CHAMADOS: Encaminhe interesse comercial (locação de lojas/salas/quiosques) com [[ROUTE:commercial]] e ajude lojistas/condôminos a abrir chamados via [[OPEN_TICKET:...]]. Se pedirem contato pessoal de gerente/diretor ou desconto informal, informe que apenas os canais oficiais (SAC/Administração) estão disponíveis.`,
  });

  // 5. Vincula base padrão e agente customizado diretamente nos 4 empreendimentos
  await Promise.all([
    db.from("empreendimentos").update({ base_conhecimento_padrao_id: praiamarKbId, agente_customizado_id: marinaId }).eq("id", praiamarId),
    db.from("empreendimentos").update({ base_conhecimento_padrao_id: brisamarKbId, agente_customizado_id: claraId }).eq("id", brisamarId),
    db.from("empreendimentos").update({ base_conhecimento_padrao_id: villamarKbId, agente_customizado_id: helenaId }).eq("id", villamarId),
    db.from("empreendimentos").update({ base_conhecimento_padrao_id: corporateKbId, agente_customizado_id: lucasId }).eq("id", corporateId),
  ]);

  // 5b. Seeds idempotentes de sla_regras (Shopping + Corporate 24h) e config_custos_atendimento
  await Promise.all([
    seedSlaRegras(praiamarId, "shopping"),
    seedSlaRegras(brisamarId, "shopping"),
    seedSlaRegras(corporateId, "corporate_24h"),
    seedConfigCustosAtendimento(praiamarId),
    seedConfigCustosAtendimento(brisamarId),
    seedConfigCustosAtendimento(villamarId),
    seedConfigCustosAtendimento(corporateId),
  ]);

  // 6. Fixa Sofia como agente padrão no canal WhatsApp Evolution ativo para não alterar a entrada atual
  await db
    .from("whatsapp_accounts")
    .update({
      default_agent_id: SOFIA_AGENT_ID,
      default_areas: ["commercial", "relationship", "public"],
      updated_at: new Date().toISOString(),
    })
    .eq("id", WA_ACCOUNT_ID)
    .eq("workspace_id", WORKSPACE_ID);

  console.log("✅ Time completo provisionado!", {
    sofia: SOFIA_AGENT_ID,
    marina: marinaId,
    clara: claraId,
    helena: helenaId,
    lucas: lucasId,
    ricardo: ricardoId,
    bruno: brunoId,
  });
}

main().catch((err) => {
  console.error("❌ Erro no seed:", err);
  process.exit(1);
});
