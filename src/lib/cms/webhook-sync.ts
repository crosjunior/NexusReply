import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { admin } from "../supabase/admin";
import { invalidarCacheEmpreendimento } from "./cache";
import type { IntegracaoColecao, IntegracaoSyncRow } from "./types";

export function hashWebhookSecret(secret: string): string {
  return createHash("sha256").update(secret.trim()).digest("hex");
}

export function generateWebhookSecret(): { secret: string; hash: string; prefix: string } {
  const secret = `nxs_live_${randomBytes(24).toString("hex")}`;
  return {
    secret,
    hash: hashWebhookSecret(secret),
    prefix: `${secret.slice(0, 14)}...`,
  };
}

export function verifyWebhookSecret(provided: string | null | undefined, expectedHash: string | null | undefined): boolean {
  if (!provided || !expectedHash) return false;
  const candidate = Buffer.from(hashWebhookSecret(provided), "utf8");
  const expected = Buffer.from(expectedHash.trim(), "utf8");
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

export function extractBearerOrHeaderSecret(headers: Headers): string | null {
  const auth = headers.get("authorization") || headers.get("Authorization");
  if (auth) {
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (match?.[1]) return match[1].trim();
  }
  const direct = headers.get("x-webhook-secret") || headers.get("X-Webhook-Secret");
  return direct ? direct.trim() : null;
}

const rateBucket = new Map<string, number[]>();

/** Limite de taxa em memória: máximo 30 requisições por minuto por integração. */
export function checkWebhookRateLimit(integracaoId: string, maxPerMin = 30): boolean {
  const now = Date.now();
  const windowStart = now - 60_000;
  const entries = (rateBucket.get(integracaoId) ?? []).filter((t) => t > windowStart);
  if (entries.length >= maxPerMin) {
    rateBucket.set(integracaoId, entries);
    return false;
  }
  entries.push(now);
  rateBucket.set(integracaoId, entries);
  return true;
}

export interface SyncItemValidationError {
  index: number;
  external_id: string | null;
  field: string;
  message: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(val: unknown): val is string {
  if (typeof val !== "string" || !ISO_DATE_RE.test(val.trim())) return false;
  const [y, m, d] = val.trim().split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function strOrNull(v: unknown, max = 2000): string | null {
  if (typeof v !== "string") return null;
  const trimmed = v.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function strArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => String(x ?? "").trim()).filter(Boolean);
}

export function validateSyncItem(
  colecao: IntegracaoColecao,
  raw: unknown,
  index: number,
  extraMeta: { workspace_id: string; empreendimento_id: string; integracao_id: string },
): { ok: true; record: Record<string, unknown>; external_id: string } | { ok: false; error: SyncItemValidationError } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      error: { index, external_id: null, field: "item", message: "Cada item deve ser um objeto JSON" },
    };
  }
  const obj = raw as Record<string, unknown>;
  const externalId = strOrNull(obj.external_id, 180);
  if (!externalId) {
    return {
      ok: false,
      error: { index, external_id: null, field: "external_id", message: "Campo external_id obrigatório" },
    };
  }

  const nowIso = new Date().toISOString();
  const base = {
    workspace_id: extraMeta.workspace_id,
    empreendimento_id: extraMeta.empreendimento_id,
    integracao_id: extraMeta.integracao_id,
    external_id: externalId,
    origem_dados: "webhook",
    ultima_sincronizacao: nowIso,
    ativo: typeof obj.ativo === "boolean" ? obj.ativo : true,
    atualizado_em: nowIso,
  };

  if (colecao === "diretorio_itens") {
    const nome = strOrNull(obj.nome ?? obj.titulo, 240);
    if (!nome) {
      return {
        ok: false,
        error: { index, external_id: externalId, field: "nome", message: "Campo nome obrigatório" },
      };
    }
    return {
      ok: true,
      external_id: externalId,
      record: {
        ...base,
        nome,
        categoria: strOrNull(obj.categoria, 120),
        subcategoria: strOrNull(obj.subcategoria, 120),
        apelidos_busca: strArray(obj.apelidos_busca),
        palavras_chave: strArray(obj.palavras_chave),
        localizacao: strOrNull(obj.localizacao, 240),
        descricao_curta: strOrNull(obj.descricao_curta, 600),
        horario_especifico: strOrNull(obj.horario_especifico, 240),
        telefone_whatsapp: strOrNull(obj.telefone_whatsapp, 120),
        site_ou_instagram: strOrNull(obj.site_ou_instagram, 300),
        logo_url: strOrNull(obj.logo_url, 600),
        destaque_lp: Boolean(obj.destaque_lp),
      },
    };
  }

  // Demais coleções exigem titulo, data_inicio e data_fim
  const titulo = strOrNull(obj.titulo, 240);
  if (!titulo) {
    return {
      ok: false,
      error: { index, external_id: externalId, field: "titulo", message: "Campo titulo obrigatório" },
    };
  }

  if (!isValidIsoDate(obj.data_inicio)) {
    return {
      ok: false,
      error: { index, external_id: externalId, field: "data_inicio", message: "Formato esperado: AAAA-MM-DD" },
    };
  }
  if (!isValidIsoDate(obj.data_fim)) {
    return {
      ok: false,
      error: { index, external_id: externalId, field: "data_fim", message: "Formato esperado: AAAA-MM-DD" },
    };
  }
  const dataInicio = obj.data_inicio.trim();
  const dataFim = obj.data_fim.trim();
  if (dataFim < dataInicio) {
    return {
      ok: false,
      error: { index, external_id: externalId, field: "data_fim", message: "data_fim deve ser >= data_inicio" },
    };
  }

  if (colecao === "programacao_dinamica") {
    const sessoes = Array.isArray(obj.horarios_sessoes) ? obj.horarios_sessoes : [];
    return {
      ok: true,
      external_id: externalId,
      record: {
        ...base,
        tipo_programacao: strOrNull(obj.tipo_programacao, 60) || "cinema",
        titulo,
        categoria_genero: strOrNull(obj.categoria_genero, 120),
        classificacao: strOrNull(obj.classificacao, 60),
        descricao_curta: strOrNull(obj.descricao_curta, 600),
        horarios_sessoes: sessoes,
        link_externo: strOrNull(obj.link_externo, 600),
        imagem_url: strOrNull(obj.imagem_url, 600),
        video_trailer_url: strOrNull(obj.video_trailer_url, 600),
        data_inicio: dataInicio,
        data_fim: dataFim,
      },
    };
  }

  if (colecao === "agenda_eventos") {
    return {
      ok: true,
      external_id: externalId,
      record: {
        ...base,
        titulo,
        categoria: strOrNull(obj.categoria, 120),
        descricao_curta: strOrNull(obj.descricao_curta, 800),
        local_interno: strOrNull(obj.local_interno, 240),
        data_inicio: dataInicio,
        data_fim: dataFim,
        horarios_texto: strOrNull(obj.horarios_texto, 240),
        gratuito: typeof obj.gratuito === "boolean" ? obj.gratuito : true,
        valor_ou_regra: strOrNull(obj.valor_ou_regra, 300),
        link_detalhes_ou_inscricao: strOrNull(obj.link_detalhes_ou_inscricao, 600),
        imagem_url: strOrNull(obj.imagem_url, 600),
        video_url: strOrNull(obj.video_url, 600),
      },
    };
  }

  // campanhas_ofertas
  return {
    ok: true,
    external_id: externalId,
    record: {
      ...base,
      titulo,
      descricao: strOrNull(obj.descricao, 800),
      regras_principais: strOrNull(obj.regras_principais, 800),
      data_inicio: dataInicio,
      data_fim: dataFim,
      link_regulamento: strOrNull(obj.link_regulamento, 600),
      imagem_url: strOrNull(obj.imagem_url, 600),
    },
  };
}

export async function executeWebhookSync(opts: {
  integracaoId: string;
  secret: string | null;
  idempotencyKey?: string | null;
  rawBody: string;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const db = admin();
  const { data: integRow, error: integErr } = await db
    .from("integracoes_sync")
    .select("*")
    .eq("id", opts.integracaoId)
    .maybeSingle();

  if (integErr || !integRow || !integRow.ativo) {
    return {
      status: 404,
      body: { status: "error", message: "Integração não encontrada ou desativada." },
    };
  }

  const integ = integRow as IntegracaoSyncRow;
  if (!verifyWebhookSecret(opts.secret, integ.webhook_secret_hash)) {
    return {
      status: 401,
      body: { status: "error", message: "Token ausente ou inválido." },
    };
  }

  if (!checkWebhookRateLimit(integ.id, 30)) {
    return {
      status: 429,
      body: { status: "error", message: "Limite de taxa excedido (máx. 30 req/min)." },
    };
  }

  const idemKey = opts.idempotencyKey?.trim() || null;
  if (idemKey) {
    const { data: prevExec } = await db
      .from("integracoes_sync_execucoes")
      .select("status_http, resposta")
      .eq("integracao_id", integ.id)
      .eq("idempotency_key", idemKey)
      .maybeSingle();

    if (prevExec) {
      return {
        status: Number(prevExec.status_http ?? 200),
        body: { ...(prevExec.resposta as Record<string, unknown>), idempotent_replay: true },
      };
    }
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(opts.rawBody) as Record<string, unknown>;
  } catch {
    return {
      status: 422,
      body: { status: "error", message: "JSON malformado." },
    };
  }

  const mode = payload?.mode;
  const items = payload?.items;
  if (mode !== "upsert" && mode !== "replace_all") {
    return {
      status: 422,
      body: { status: "error", message: "Campo 'mode' deve ser 'upsert' ou 'replace_all'." },
    };
  }
  if (!Array.isArray(items) || (mode === "upsert" && items.length === 0)) {
    return {
      status: 422,
      body: { status: "error", message: "Campo 'items' deve ser um array não vazio para mode='upsert'." },
    };
  }

  const validRecords: Record<string, unknown>[] = [];
  const validExtIds: string[] = [];
  const errors: SyncItemValidationError[] = [];

  for (let i = 0; i < items.length; i++) {
    const res = validateSyncItem(integ.colecao_destino, items[i], i, {
      workspace_id: integ.workspace_id,
      empreendimento_id: integ.empreendimento_id,
      integracao_id: integ.id,
    });
    if (res.ok) {
      validRecords.push(res.record);
      validExtIds.push(res.external_id);
    } else {
      errors.push(res.error);
    }
  }

  let inserted = 0;
  let updated = 0;
  let deactivated = 0;

  // Verifica quais external_id já existem para computar inserted vs updated
  const { data: existingRows } = await db
    .from(integ.colecao_destino)
    .select("id, external_id, ativo")
    .eq("integracao_id", integ.id);

  const existingMap = new Map<string, { id: string; ativo: boolean }>();
  for (const row of existingRows ?? []) {
    if (row.external_id) {
      existingMap.set(String(row.external_id), { id: String(row.id), ativo: Boolean(row.ativo) });
    }
  }

  if (validRecords.length > 0) {
    const { error: upsertErr } = await db
      .from(integ.colecao_destino)
      .upsert(validRecords, { onConflict: "integracao_id,external_id" });

    if (upsertErr) {
      await db
        .from("integracoes_sync")
        .update({
          ultimo_status: "error",
          ultimo_erro: upsertErr.message,
          ultima_execucao: new Date().toISOString(),
        })
        .eq("id", integ.id);
      return {
        status: 422,
        body: { status: "error", message: upsertErr.message },
      };
    }

    for (const extId of validExtIds) {
      if (existingMap.has(extId)) updated++;
      else inserted++;
    }
  }

  if (mode === "replace_all") {
    const validSet = new Set(validExtIds);
    const toDeactivate = Array.from(existingMap.entries())
      .filter(([extId, info]) => info.ativo && !validSet.has(extId))
      .map(([, info]) => info.id);

    if (toDeactivate.length > 0) {
      await db
        .from(integ.colecao_destino)
        .update({ ativo: false, atualizado_em: new Date().toISOString() })
        .in("id", toDeactivate);
      deactivated = toDeactivate.length;
    }
  }

  await invalidarCacheEmpreendimento(integ.empreendimento_id, integ.workspace_id);

  const summary = {
    received: items.length,
    inserted,
    updated,
    deactivated,
    failed: errors.length,
  };

  const processedAt = new Date().toISOString();
  const hasSuccess = inserted + updated + deactivated > 0 || errors.length === 0;
  const httpStatus = errors.length === 0 ? 200 : hasSuccess ? 207 : 422;
  const statusLabel = errors.length === 0 ? "ok" : hasSuccess ? "partial" : "error";
  const syncId = `sync_${randomBytes(4).toString("hex")}`;

  const responseBody: Record<string, unknown> = {
    status: statusLabel,
    sync_id: syncId,
    empreendimento_id: integ.empreendimento_id,
    mode,
    summary,
    cache_invalidated: true,
    processed_at: processedAt,
    ...(errors.length > 0 ? { errors } : {}),
  };

  await Promise.all([
    db
      .from("integracoes_sync")
      .update({
        ultimo_status: statusLabel,
        ultimo_erro: errors.length > 0 ? `${errors.length} item(ns) com erro` : null,
        ultimo_resumo: summary,
        ultima_execucao: processedAt,
        atualizado_em: processedAt,
      })
      .eq("id", integ.id),
    db.from("integracoes_sync_execucoes").insert({
      integracao_id: integ.id,
      workspace_id: integ.workspace_id,
      idempotency_key: idemKey,
      status_http: httpStatus,
      resposta: responseBody,
    }),
  ]);

  return { status: httpStatus, body: responseBody };
}
