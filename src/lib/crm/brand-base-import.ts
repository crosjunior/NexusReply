/**
 * Motor genérico e idempotente de importação da base de prospecção por marcas (Fase 4).
 * - Valida integridade referencial antes de gravar qualquer registro (tudo ou nada).
 * - Suporta DRY-RUN (padrão) e gravação explícita (`confirm: true`).
 * - Não dispara automações, notificações, follow-ups, reativação nem mensagens.
 * - Não sobrescreve campos listados em `user_edited_fields`.
 * - Permite desfazer o lote (`undoBrandBaseImport`), removendo somente o que o lote criou.
 * - Sem imports de `server-only` para poder ser usado também por scripts CLI administrativos.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeBrandKey } from "./brand-routing";

export interface ImportUsuarioRow {
  usuario_id: string;
  nome: string | null;
  papel: "executivo" | "gerente_comercial" | string;
  email: string | null;
}

export interface ImportEtapaRow {
  etapa_id: string;
  funil: string;
  ordem: number;
  nome: string;
  situacao: "aberto" | "pausado" | "ganho" | "perdido" | string;
  descricao?: string | null;
}

export interface ImportMarcaRow {
  marca_id: string;
  nome: string;
  nome_normalizado: string;
  roteamento: "automatico" | "gerente_comercial" | string;
  executivo_id: string | null;
  destaque?: boolean;
  lead_referencia_id?: string | null;
}

export interface ImportApelidoRow {
  apelido_normalizado: string;
  marca_id: string;
}

export interface ImportNegocioRow {
  lead_id: string;
  marca_id: string;
  contato_id: string | null;
  etapa_id: string;
  executivo_id: string | null;
  executivo_anterior_id: string | null;
  marca_no_registro: string | null;
  data_inclusao: string | null;
  data_inclusao_origem: string | null;
  ultimo_contato: string | null;
  ultimo_contato_origem: string | null;
  listas_origem?: string[] | null;
  alertas?: string[] | null;
  linha_planilha?: number | null;
  importado?: boolean;
}

export interface ImportNotaRow {
  nota_id: string;
  lead_id: string;
  tipo: string;
  texto: string;
}

export interface ImportOcupacaoRow {
  ocupacao_id: string;
  lead_id: string;
  status_operacional: string | null;
  time_out: string | null;
  time_out_concluido?: boolean | null;
  observacao_dashboard: string | null;
}

export interface ImportOcupacaoUnidadeRow {
  ocupacao_id: string;
  suc: string;
}

export interface ImportUnidadeRow {
  suc: string;
}

export interface BrandBaseDataset {
  usuarios: ImportUsuarioRow[];
  etapas: ImportEtapaRow[];
  marcas: ImportMarcaRow[];
  marca_apelidos: ImportApelidoRow[];
  negocios: ImportNegocioRow[];
  notas: ImportNotaRow[];
  ocupacoes: ImportOcupacaoRow[];
  ocupacao_unidades: ImportOcupacaoUnidadeRow[];
  unidades: ImportUnidadeRow[];
  fila_distribuicao: unknown[];
}

export type UserMapping = Record<string, string | null | undefined>;

export interface CollectionCounter {
  total: number;
  create: number;
  update: number;
  skip: number;
}

export interface ImportPlanReport {
  ok: boolean;
  dryRun: boolean;
  batchId: string | null;
  errors: string[];
  counts: Record<string, CollectionCounter>;
  totals: { create: number; update: number; skip: number };
}

/** Valida referências internas e o mapeamento de usuários antes de tocar no banco. */
export function validateBrandBaseDataset(
  data: BrandBaseDataset,
  userMapping: UserMapping,
): string[] {
  const errors: string[] = [];

  const usuarioIds = new Set(data.usuarios.map((u) => u.usuario_id));
  const etapaIds = new Set<string>();
  for (const e of data.etapas) {
    if (etapaIds.has(e.etapa_id)) errors.push(`Etapa duplicada: ${e.etapa_id}`);
    etapaIds.add(e.etapa_id);
  }

  const marcaIds = new Set<string>();
  for (const m of data.marcas) {
    if (marcaIds.has(m.marca_id)) errors.push(`Marca duplicada: ${m.marca_id}`);
    marcaIds.add(m.marca_id);
    if (m.executivo_id && !usuarioIds.has(m.executivo_id)) {
      errors.push(`Marca ${m.marca_id} referencia usuario_id inexistente: ${m.executivo_id}`);
    }
  }

  const apelidos = new Set<string>();
  for (const a of data.marca_apelidos) {
    const norm = normalizeBrandKey(a.apelido_normalizado);
    if (apelidos.has(norm)) errors.push(`Apelido duplicado: ${norm}`);
    apelidos.add(norm);
    if (!marcaIds.has(a.marca_id)) {
      errors.push(`Apelido "${a.apelido_normalizado}" referencia marca_id inexistente: ${a.marca_id}`);
    }
  }

  const leadIds = new Set<string>();
  for (const n of data.negocios) {
    if (leadIds.has(n.lead_id)) errors.push(`Negócio duplicado: ${n.lead_id}`);
    leadIds.add(n.lead_id);
    if (!marcaIds.has(n.marca_id)) {
      errors.push(`Negócio ${n.lead_id} referencia marca_id inexistente: ${n.marca_id}`);
    }
    if (!etapaIds.has(n.etapa_id)) {
      errors.push(`Negócio ${n.lead_id} referencia etapa_id inexistente: ${n.etapa_id}`);
    }
    if (n.executivo_id && !usuarioIds.has(n.executivo_id)) {
      errors.push(`Negócio ${n.lead_id} referencia executivo_id inexistente: ${n.executivo_id}`);
    }
  }

  for (const nota of data.notas) {
    if (!leadIds.has(nota.lead_id)) {
      errors.push(`Nota ${nota.nota_id} referencia lead_id inexistente: ${nota.lead_id}`);
    }
  }

  const unidadeSucs = new Set<string>();
  for (const u of data.unidades) {
    if (unidadeSucs.has(u.suc)) errors.push(`Unidade duplicada: ${u.suc}`);
    unidadeSucs.add(u.suc);
  }

  const ocupacaoIds = new Set<string>();
  for (const o of data.ocupacoes) {
    if (ocupacaoIds.has(o.ocupacao_id)) errors.push(`Ocupação duplicada: ${o.ocupacao_id}`);
    ocupacaoIds.add(o.ocupacao_id);
    if (!leadIds.has(o.lead_id)) {
      errors.push(`Ocupação ${o.ocupacao_id} referencia lead_id inexistente: ${o.lead_id}`);
    }
  }

  for (const ou of data.ocupacao_unidades) {
    if (!ocupacaoIds.has(ou.ocupacao_id)) {
      errors.push(`Vínculo ocupacao_unidades referencia ocupacao_id inexistente: ${ou.ocupacao_id}`);
    }
    if (!unidadeSucs.has(ou.suc)) {
      errors.push(`Vínculo ocupacao_unidades referencia suc inexistente: ${ou.suc}`);
    }
  }

  // Avisa/exige mapeamento apenas para executivos referenciados
  const requiredExecs = new Set<string>();
  for (const m of data.marcas) if (m.executivo_id) requiredExecs.add(m.executivo_id);
  for (const n of data.negocios) if (n.executivo_id) requiredExecs.add(n.executivo_id);
  for (const execId of requiredExecs) {
    if (!userMapping[execId]) {
      errors.push(`Mapeamento ausente para usuario_id "${execId}" no arquivo de mapeamento.`);
    }
  }

  return errors;
}

/** Remove de `patch` qualquer campo que já foi editado manualmente pelo usuário no app. */
export function filterUneditedFields<T extends Record<string, unknown>>(
  patch: T,
  userEditedFields: string[] | null | undefined,
): Partial<T> {
  if (!userEditedFields || userEditedFields.length === 0) return { ...patch };
  const blocked = new Set(userEditedFields);
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (!blocked.has(k)) {
      (out as Record<string, unknown>)[k] = v;
    }
  }
  return out;
}

function emptyCounter(total = 0): CollectionCounter {
  return { total, create: 0, update: 0, skip: 0 };
}

function mapStageStatus(situacao: string): { is_won: boolean; is_lost: boolean } {
  const s = (situacao || "").toLowerCase();
  return { is_won: s === "ganho", is_lost: s === "perdido" };
}

function dealStatusFromStage(situacao: string): "open" | "won" | "lost" {
  const s = (situacao || "").toLowerCase();
  if (s === "ganho") return "won";
  if (s === "perdido") return "lost";
  return "open";
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/**
 * Executa a importação (em modo DRY-RUN por padrão).
 * Nunca chama `runAutomations`, `notify`, `ensureAutoDealForContact` nem filas de envio.
 */
export async function runBrandBaseImport(opts: {
  db: SupabaseClient;
  workspaceId: string;
  dataset: BrandBaseDataset;
  userMapping: UserMapping;
  confirm?: boolean;
  fileName?: string;
  createdBy?: string | null;
}): Promise<ImportPlanReport> {
  const { db, workspaceId, dataset, userMapping, confirm = false } = opts;
  const errors = validateBrandBaseDataset(dataset, userMapping);
  const counts: Record<string, CollectionCounter> = {
    etapas: emptyCounter(dataset.etapas.length),
    marcas: emptyCounter(dataset.marcas.length),
    marca_apelidos: emptyCounter(dataset.marca_apelidos.length),
    negocios: emptyCounter(dataset.negocios.length),
    notas: emptyCounter(dataset.notas.length),
    unidades: emptyCounter(dataset.unidades.length),
    ocupacoes: emptyCounter(dataset.ocupacoes.length),
    ocupacao_unidades: emptyCounter(dataset.ocupacao_unidades.length),
  };

  const sumTotals = () => {
    let create = 0;
    let update = 0;
    let skip = 0;
    for (const c of Object.values(counts)) {
      create += c.create;
      update += c.update;
      skip += c.skip;
    }
    return { create, update, skip };
  };

  if (errors.length > 0) {
    return { ok: false, dryRun: !confirm, batchId: null, errors, counts, totals: sumTotals() };
  }

  const pipelineName = dataset.etapas[0]?.funil?.trim() || "Locação Comercial";
  const nowIso = new Date().toISOString();

  // Verifica registros existentes para cálculo exato de DRY-RUN
  const [pipeRes, brandsRes, aliasesRes, dealsRes, notesRes, unitsRes, occsRes] = await Promise.all([
    db.from("pipelines").select("id, name").eq("workspace_id", workspaceId).eq("name", pipelineName).maybeSingle(),
    db.from("brands").select("id, external_id, user_edited_fields").eq("workspace_id", workspaceId).limit(5000),
    db.from("brand_aliases").select("id, normalized_alias").eq("workspace_id", workspaceId).limit(10000),
    db.from("deals").select("id, external_id, user_edited_fields").eq("workspace_id", workspaceId).not("external_id", "is", null).limit(10000),
    db.from("activities").select("id, external_id").eq("workspace_id", workspaceId).not("external_id", "is", null).limit(10000),
    db.from("commercial_units").select("id, suc").eq("workspace_id", workspaceId).limit(5000),
    db.from("occupancies").select("id, external_id, user_edited_fields").eq("workspace_id", workspaceId).limit(5000),
  ]);

  const existingPipelineId = (pipeRes.data?.id as string | undefined) ?? null;
  let existingStageMap = new Map<string, string>();
  if (existingPipelineId) {
    const stRes = await db
      .from("pipeline_stages")
      .select("id, external_id")
      .eq("workspace_id", workspaceId)
      .eq("pipeline_id", existingPipelineId);
    for (const s of stRes.data ?? []) {
      if (s.external_id) existingStageMap.set(String(s.external_id), String(s.id));
    }
  }

  const existingBrandMap = new Map<string, { id: string; edited: string[] }>();
  for (const b of brandsRes.data ?? []) {
    existingBrandMap.set(String(b.external_id), {
      id: String(b.id),
      edited: (b.user_edited_fields as string[] | null) ?? [],
    });
  }
  const existingAliasMap = new Map<string, string>();
  for (const a of aliasesRes.data ?? []) {
    existingAliasMap.set(String(a.normalized_alias), String(a.id));
  }
  const existingDealMap = new Map<string, { id: string; edited: string[] }>();
  for (const d of dealsRes.data ?? []) {
    existingDealMap.set(String(d.external_id), {
      id: String(d.id),
      edited: (d.user_edited_fields as string[] | null) ?? [],
    });
  }
  const existingNoteMap = new Map<string, string>();
  for (const n of notesRes.data ?? []) {
    existingNoteMap.set(String(n.external_id), String(n.id));
  }
  const existingUnitMap = new Map<string, string>();
  for (const u of unitsRes.data ?? []) {
    existingUnitMap.set(String(u.suc), String(u.id));
  }
  const existingOccMap = new Map<string, { id: string; edited: string[] }>();
  for (const o of occsRes.data ?? []) {
    existingOccMap.set(String(o.external_id), {
      id: String(o.id),
      edited: (o.user_edited_fields as string[] | null) ?? [],
    });
  }

  for (const e of dataset.etapas) {
    if (existingStageMap.has(e.etapa_id)) counts.etapas.update++;
    else counts.etapas.create++;
  }
  for (const m of dataset.marcas) {
    if (existingBrandMap.has(m.marca_id)) counts.marcas.update++;
    else counts.marcas.create++;
  }
  for (const a of dataset.marca_apelidos) {
    const norm = normalizeBrandKey(a.apelido_normalizado);
    if (existingAliasMap.has(norm)) counts.marca_apelidos.skip++;
    else counts.marca_apelidos.create++;
  }
  for (const n of dataset.negocios) {
    if (existingDealMap.has(n.lead_id)) counts.negocios.update++;
    else counts.negocios.create++;
  }
  for (const nt of dataset.notas) {
    if (existingNoteMap.has(nt.nota_id)) counts.notas.skip++;
    else counts.notas.create++;
  }
  for (const u of dataset.unidades) {
    if (existingUnitMap.has(u.suc)) counts.unidades.skip++;
    else counts.unidades.create++;
  }
  for (const o of dataset.ocupacoes) {
    if (existingOccMap.has(o.ocupacao_id)) counts.ocupacoes.update++;
    else counts.ocupacoes.create++;
  }
  counts.ocupacao_unidades.create = dataset.ocupacao_unidades.length;

  if (!confirm) {
    return { ok: true, dryRun: true, batchId: null, errors: [], counts, totals: sumTotals() };
  }

  // Cria registro do lote em data_imports (permite rollback seguro do lote)
  const batchRes = await db
    .from("data_imports")
    .insert({
      workspace_id: workspaceId,
      object: "brand_base",
      file_name: opts.fileName ?? "brand-base-json",
      status: "processing",
      dedupe_strategy: "update",
      total_rows:
        dataset.etapas.length +
        dataset.marcas.length +
        dataset.marca_apelidos.length +
        dataset.negocios.length +
        dataset.notas.length +
        dataset.unidades.length +
        dataset.ocupacoes.length +
        dataset.ocupacao_unidades.length,
      created_by: opts.createdBy ?? null,
    })
    .select("id")
    .single();

  if (batchRes.error || !batchRes.data?.id) {
    return {
      ok: false,
      dryRun: false,
      batchId: null,
      errors: [`Falha ao registrar lote em data_imports: ${batchRes.error?.message}`],
      counts,
      totals: sumTotals(),
    };
  }

  const batchId = String(batchRes.data.id);
  const createdIds: Record<string, string[]> = {
    pipelines: [],
    pipeline_stages: [],
    brands: [],
    brand_aliases: [],
    deals: [],
    activities: [],
    commercial_units: [],
    occupancies: [],
  };

  try {
    // 1. Funil e Etapas (NÃO altera funis existentes!)
    let pipelineId = existingPipelineId;
    if (!pipelineId) {
      const pIns = await db
        .from("pipelines")
        .insert({
          workspace_id: workspaceId,
          name: pipelineName,
          objective: "Prospecção e locação comercial",
          kind: "commercial",
          is_default: false,
        })
        .select("id")
        .single();
      if (pIns.error || !pIns.data?.id) throw new Error(`Erro ao criar funil: ${pIns.error?.message}`);
      pipelineId = String(pIns.data.id);
      createdIds.pipelines.push(pipelineId);
    }

    const stageIdByExternal = new Map<string, string>();
    const stageSituacaoByExternal = new Map<string, string>();
    for (const e of dataset.etapas) {
      stageSituacaoByExternal.set(e.etapa_id, e.situacao);
      const flags = mapStageStatus(e.situacao);
      const existingStageId = existingStageMap.get(e.etapa_id);
      if (existingStageId) {
        await db
          .from("pipeline_stages")
          .update({
            name: e.nome,
            position: e.ordem,
            stage_status: e.situacao,
            description: e.descricao ?? null,
            is_won: flags.is_won,
            is_lost: flags.is_lost,
          })
          .eq("id", existingStageId)
          .eq("workspace_id", workspaceId);
        stageIdByExternal.set(e.etapa_id, existingStageId);
      } else {
        const sIns = await db
          .from("pipeline_stages")
          .insert({
            workspace_id: workspaceId,
            pipeline_id: pipelineId,
            external_id: e.etapa_id,
            name: e.nome,
            position: e.ordem,
            stage_status: e.situacao,
            description: e.descricao ?? null,
            is_won: flags.is_won,
            is_lost: flags.is_lost,
          })
          .select("id")
          .single();
        if (sIns.error || !sIns.data?.id) throw new Error(`Erro ao criar etapa ${e.etapa_id}: ${sIns.error?.message}`);
        stageIdByExternal.set(e.etapa_id, String(sIns.data.id));
        createdIds.pipeline_stages.push(String(sIns.data.id));
      }
    }

    // 2. Marcas
    const brandIdByExternal = new Map<string, string>();
    for (const batch of chunk(dataset.marcas, 200)) {
      const toInsert: Record<string, unknown>[] = [];
      for (const m of batch) {
        const execUuid = m.executivo_id ? (userMapping[m.executivo_id] ?? null) : null;
        const normName = normalizeBrandKey(m.nome_normalizado || m.nome);
        const existing = existingBrandMap.get(m.marca_id);
        if (existing) {
          const patch = filterUneditedFields(
            {
              name: m.nome,
              normalized_name: normName,
              routing_mode: m.roteamento === "automatico" ? "automatico" : "gerente_comercial",
              executive_user_id: execUuid,
              featured: Boolean(m.destaque),
              reference_lead_external_id: m.lead_referencia_id ?? null,
              updated_at: nowIso,
            },
            existing.edited,
          );
          if (Object.keys(patch).length > 0) {
            await db.from("brands").update(patch).eq("id", existing.id).eq("workspace_id", workspaceId);
          }
          brandIdByExternal.set(m.marca_id, existing.id);
        } else {
          toInsert.push({
            workspace_id: workspaceId,
            external_id: m.marca_id,
            name: m.nome,
            normalized_name: normName,
            routing_mode: m.roteamento === "automatico" ? "automatico" : "gerente_comercial",
            executive_user_id: execUuid,
            featured: Boolean(m.destaque),
            reference_lead_external_id: m.lead_referencia_id ?? null,
            is_imported: true,
            imported_at: nowIso,
            import_batch_id: batchId,
          });
        }
      }
      if (toInsert.length > 0) {
        const bIns = await db.from("brands").insert(toInsert).select("id, external_id");
        if (bIns.error) throw new Error(`Erro ao inserir marcas: ${bIns.error.message}`);
        for (const row of bIns.data ?? []) {
          brandIdByExternal.set(String(row.external_id), String(row.id));
          createdIds.brands.push(String(row.id));
        }
      }
    }

    // 3. Apelidos de marca
    for (const batch of chunk(dataset.marca_apelidos, 300)) {
      const toInsert: Record<string, unknown>[] = [];
      for (const a of batch) {
        const norm = normalizeBrandKey(a.apelido_normalizado);
        if (existingAliasMap.has(norm)) continue;
        const brandUuid = brandIdByExternal.get(a.marca_id);
        if (!brandUuid) continue;
        toInsert.push({
          workspace_id: workspaceId,
          brand_id: brandUuid,
          normalized_alias: norm,
          is_imported: true,
          imported_at: nowIso,
          import_batch_id: batchId,
        });
      }
      if (toInsert.length > 0) {
        const aIns = await db.from("brand_aliases").insert(toInsert).select("id");
        if (aIns.error) throw new Error(`Erro ao inserir apelidos: ${aIns.error.message}`);
        for (const row of aIns.data ?? []) createdIds.brand_aliases.push(String(row.id));
      }
    }

    // 4. Negócios (sem contact_id fictício, sem automações, sem notificações)
    const dealIdByExternal = new Map<string, string>();
    for (const batch of chunk(dataset.negocios, 200)) {
      const toInsert: Record<string, unknown>[] = [];
      for (const n of batch) {
        const brandUuid = brandIdByExternal.get(n.marca_id) ?? null;
        const stageUuid = stageIdByExternal.get(n.etapa_id);
        if (!stageUuid) continue;
        const situacao = stageSituacaoByExternal.get(n.etapa_id) ?? "aberto";
        const execUuid = n.executivo_id ? (userMapping[n.executivo_id] ?? null) : null;
        const prevExecUuid = n.executivo_anterior_id ? (userMapping[n.executivo_anterior_id] ?? null) : null;
        const title = n.marca_no_registro?.trim() || n.lead_id;
        const existing = existingDealMap.get(n.lead_id);

        if (existing) {
          const patch = filterUneditedFields(
            {
              pipeline_id: pipelineId,
              stage_id: stageUuid,
              title,
              brand_id: brandUuid,
              owner_user_id: execUuid,
              previous_executive_user_id: prevExecUuid,
              brand_name_raw: n.marca_no_registro ?? null,
              status: dealStatusFromStage(situacao),
              included_at: n.data_inclusao ?? null,
              included_at_source: n.data_inclusao_origem ?? null,
              last_contact_at: n.ultimo_contato ?? null,
              last_contact_at_source: n.ultimo_contato_origem ?? null,
              origin_lists: n.listas_origem ?? [],
              alerts: n.alertas ?? [],
              source_row: n.linha_planilha ?? null,
              updated_at: nowIso,
            },
            existing.edited,
          );
          if (Object.keys(patch).length > 0) {
            await db.from("deals").update(patch).eq("id", existing.id).eq("workspace_id", workspaceId);
          }
          dealIdByExternal.set(n.lead_id, existing.id);
        } else {
          toInsert.push({
            workspace_id: workspaceId,
            pipeline_id: pipelineId,
            stage_id: stageUuid,
            external_id: n.lead_id,
            title,
            value: 0,
            contact_id: null,
            brand_id: brandUuid,
            owner_user_id: execUuid,
            previous_executive_user_id: prevExecUuid,
            brand_name_raw: n.marca_no_registro ?? null,
            status: dealStatusFromStage(situacao),
            source: "import",
            included_at: n.data_inclusao ?? null,
            included_at_source: n.data_inclusao_origem ?? null,
            last_contact_at: n.ultimo_contato ?? null,
            last_contact_at_source: n.ultimo_contato_origem ?? null,
            origin_lists: n.listas_origem ?? [],
            alerts: n.alertas ?? [],
            source_row: n.linha_planilha ?? null,
            is_imported: true,
            imported_at: nowIso,
            import_batch_id: batchId,
          });
        }
      }
      if (toInsert.length > 0) {
        const dIns = await db.from("deals").insert(toInsert).select("id, external_id");
        if (dIns.error) throw new Error(`Erro ao inserir negócios: ${dIns.error.message}`);
        for (const row of dIns.data ?? []) {
          dealIdByExternal.set(String(row.external_id), String(row.id));
          createdIds.deals.push(String(row.id));
        }
      }
    }

    // 5. Notas (em activities com type = 'note')
    for (const batch of chunk(dataset.notas, 200)) {
      const toInsert: Record<string, unknown>[] = [];
      for (const nt of batch) {
        if (existingNoteMap.has(nt.nota_id)) continue;
        const dealUuid = dealIdByExternal.get(nt.lead_id);
        if (!dealUuid) continue;
        toInsert.push({
          workspace_id: workspaceId,
          type: "note",
          title: nt.tipo === "observacao_executivo" ? "Observação do executivo" : "Observação de status",
          description: nt.texto,
          deal_id: dealUuid,
          external_id: nt.nota_id,
          note_kind: nt.tipo,
          is_imported: true,
          imported_at: nowIso,
          import_batch_id: batchId,
        });
      }
      if (toInsert.length > 0) {
        const nIns = await db.from("activities").insert(toInsert).select("id");
        if (nIns.error) throw new Error(`Erro ao inserir notas: ${nIns.error.message}`);
        for (const row of nIns.data ?? []) createdIds.activities.push(String(row.id));
      }
    }

    // 6. Unidades comerciais (códigos SUC)
    const unitIdBySuc = new Map<string, string>(existingUnitMap);
    const unitsToInsert = dataset.unidades
      .filter((u) => !unitIdBySuc.has(u.suc))
      .map((u) => ({
        workspace_id: workspaceId,
        suc: u.suc,
        is_imported: true,
        imported_at: nowIso,
        import_batch_id: batchId,
      }));
    for (const batch of chunk(unitsToInsert, 200)) {
      const uIns = await db.from("commercial_units").insert(batch).select("id, suc");
      if (uIns.error) throw new Error(`Erro ao inserir unidades: ${uIns.error.message}`);
      for (const row of uIns.data ?? []) {
        unitIdBySuc.set(String(row.suc), String(row.id));
        createdIds.commercial_units.push(String(row.id));
      }
    }

    // 7. Ocupações
    const occIdByExternal = new Map<string, string>();
    for (const batch of chunk(dataset.ocupacoes, 200)) {
      const toInsert: Record<string, unknown>[] = [];
      for (const o of batch) {
        const dealUuid = dealIdByExternal.get(o.lead_id);
        if (!dealUuid) continue;
        const existing = existingOccMap.get(o.ocupacao_id);
        if (existing) {
          const patch = filterUneditedFields(
            {
              deal_id: dealUuid,
              operational_status: o.status_operacional ?? null,
              timeout_date: o.time_out ?? null,
              timeout_completed: Boolean(o.time_out_concluido),
              dashboard_note: o.observacao_dashboard ?? null,
              updated_at: nowIso,
            },
            existing.edited,
          );
          if (Object.keys(patch).length > 0) {
            await db.from("occupancies").update(patch).eq("id", existing.id).eq("workspace_id", workspaceId);
          }
          occIdByExternal.set(o.ocupacao_id, existing.id);
        } else {
          toInsert.push({
            workspace_id: workspaceId,
            external_id: o.ocupacao_id,
            deal_id: dealUuid,
            operational_status: o.status_operacional ?? null,
            timeout_date: o.time_out ?? null,
            timeout_completed: Boolean(o.time_out_concluido),
            dashboard_note: o.observacao_dashboard ?? null,
            is_imported: true,
            imported_at: nowIso,
            import_batch_id: batchId,
          });
        }
      }
      if (toInsert.length > 0) {
        const oIns = await db.from("occupancies").insert(toInsert).select("id, external_id");
        if (oIns.error) throw new Error(`Erro ao inserir ocupações: ${oIns.error.message}`);
        for (const row of oIns.data ?? []) {
          occIdByExternal.set(String(row.external_id), String(row.id));
          createdIds.occupancies.push(String(row.id));
        }
      }
    }

    // 8. Vínculos ocupacao_unidades (N:N)
    const linkRows = dataset.ocupacao_unidades
      .map((ou) => {
        const occUuid = occIdByExternal.get(ou.ocupacao_id);
        const unitUuid = unitIdBySuc.get(ou.suc);
        if (!occUuid || !unitUuid) return null;
        return {
          workspace_id: workspaceId,
          occupancy_id: occUuid,
          unit_id: unitUuid,
          is_imported: true,
          imported_at: nowIso,
          import_batch_id: batchId,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    for (const batch of chunk(linkRows, 200)) {
      const lRes = await db
        .from("occupancy_units")
        .upsert(batch, { onConflict: "workspace_id,occupancy_id,unit_id", ignoreDuplicates: true });
      if (lRes.error) throw new Error(`Erro ao inserir vínculos ocupação-unidade: ${lRes.error.message}`);
    }

    const totals = sumTotals();
    await db
      .from("data_imports")
      .update({
        status: "done",
        created_rows: totals.create,
        updated_rows: totals.update,
        skipped_rows: totals.skip,
        error_rows: 0,
        created_ids: createdIds,
        finished_at: new Date().toISOString(),
      })
      .eq("id", batchId)
      .eq("workspace_id", workspaceId);

    return { ok: true, dryRun: false, batchId, errors: [], counts, totals };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Rollback automático do que o lote criou (tudo ou nada)
    await undoBrandBaseImport(db, workspaceId, batchId);
    await db
      .from("data_imports")
      .update({
        status: "failed",
        error_rows: 1,
        errors: [{ row: 0, message: msg }],
        finished_at: new Date().toISOString(),
      })
      .eq("id", batchId)
      .eq("workspace_id", workspaceId);
    return { ok: false, dryRun: false, batchId, errors: [msg], counts, totals: sumTotals() };
  }
}

/**
 * Desfaz um lote de importação removendo SOMENTE o que foi criado por `batchId`
 * (em ordem reversa de dependências).
 */
export async function undoBrandBaseImport(
  db: SupabaseClient,
  workspaceId: string,
  batchId: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    await db.from("occupancy_units").delete().eq("workspace_id", workspaceId).eq("import_batch_id", batchId);
    await db.from("occupancies").delete().eq("workspace_id", workspaceId).eq("import_batch_id", batchId);
    await db.from("commercial_units").delete().eq("workspace_id", workspaceId).eq("import_batch_id", batchId);
    await db.from("activities").delete().eq("workspace_id", workspaceId).eq("import_batch_id", batchId);
    await db.from("deals").delete().eq("workspace_id", workspaceId).eq("import_batch_id", batchId);
    await db.from("brand_aliases").delete().eq("workspace_id", workspaceId).eq("import_batch_id", batchId);
    await db.from("brands").delete().eq("workspace_id", workspaceId).eq("import_batch_id", batchId);

    const { data: imp } = await db
      .from("data_imports")
      .select("created_ids")
      .eq("id", batchId)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    const createdIds = (imp?.created_ids as Record<string, string[]> | null) ?? null;
    if (createdIds?.pipeline_stages?.length) {
      await db.from("pipeline_stages").delete().eq("workspace_id", workspaceId).in("id", createdIds.pipeline_stages);
    }
    if (createdIds?.pipelines?.length) {
      await db.from("pipelines").delete().eq("workspace_id", workspaceId).in("id", createdIds.pipelines);
    }

    await db
      .from("data_imports")
      .update({ status: "rolled_back", finished_at: new Date().toISOString() })
      .eq("id", batchId)
      .eq("workspace_id", workspaceId);

    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
