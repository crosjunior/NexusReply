import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { ensureAutoDealForContact } from "@/lib/crm/auto-deal";
import { refreshContactLeadScore } from "@/lib/crm/lead-scoring-realtime";
import { runAutomations } from "@/lib/crm/automation-runner";
import { applyAreaTag } from "@/lib/crm/areas";
import { loadWorkspaceSettingsCached } from "@/lib/workspace/features";
import { isMissingMetaAdsSchemaError } from "@/lib/marketing/meta-ads";
import {
  buildPublicCorsHeaders,
  PublicLeadPayloadSchema,
  resolveCorsOrigin,
  verifyRecaptchaV3,
} from "@/lib/webchat/public-leads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function extractClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim().slice(0, 64);
  return req.headers.get("x-real-ip")?.trim().slice(0, 64) || "unknown";
}

export async function OPTIONS(req: NextRequest) {
  const origin = req.headers.get("origin");
  return new NextResponse(null, {
    status: 204,
    headers: buildPublicCorsHeaders(origin),
  });
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  const headerKey = req.headers.get("x-workspace-key")?.trim();

  let rawBody: Record<string, unknown>;
  try {
    rawBody = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const publicKey = headerKey || (typeof rawBody.publicKey === "string" ? rawBody.publicKey.trim() : "");
  if (!publicKey) {
    return NextResponse.json({ error: "Chave pública do workspace obrigatória." }, { status: 401 });
  }

  const db = admin();
  const { data: keyRow } = await db
    .from("workspace_public_keys")
    .select("workspace_id, allowed_origins, is_active")
    .eq("public_key", publicKey)
    .eq("is_active", true)
    .maybeSingle();

  if (!keyRow?.workspace_id) {
    return NextResponse.json({ error: "Chave pública inválida ou inativa." }, { status: 401 });
  }

  const allowedOrigins = (keyRow.allowed_origins as string[] | null) ?? [];
  const corsOrigin = origin ? resolveCorsOrigin(origin, allowedOrigins) : null;
  if (origin && allowedOrigins.length > 0 && !corsOrigin) {
    return NextResponse.json({ error: "Origem não autorizada para esta empresa." }, { status: 403 });
  }
  const corsHeaders = buildPublicCorsHeaders(corsOrigin);

  // Rate limit por IP e por workspace via consume_public_rate (sem tocar rate_buckets/ig_accounts)
  const ip = extractClientIp(req);
  const [ipRate, wsRate] = await Promise.all([
    db.rpc("consume_public_rate", { p_bucket_key: `leads:ip:${ip}`, p_max_per_hour: 30 }),
    db.rpc("consume_public_rate", { p_bucket_key: `leads:ws:${keyRow.workspace_id}`, p_max_per_hour: 300 }),
  ]);
  if (ipRate.data === false || wsRate.data === false) {
    return NextResponse.json(
      { error: "Limite de requisições excedido. Tente novamente mais tarde." },
      { status: 429, headers: corsHeaders },
    );
  }

  const parsed = PublicLeadPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Dados do lead inválidos." },
      { status: 400, headers: corsHeaders },
    );
  }

  const recaptcha = await verifyRecaptchaV3(parsed.data.recaptchaToken);
  if (!recaptcha.ok) {
    return NextResponse.json(
      { error: "Validação anti-spam (reCAPTCHA) recusada." },
      { status: 403, headers: corsHeaders },
    );
  }

  const wsId = String(keyRow.workspace_id);
  const cleanPhone = parsed.data.phone.replace(/\D/g, "");
  const nowIso = new Date().toISOString();

  const utmColumns: Record<string, string> = {
    ...(parsed.data.utm_source ? { utm_source: parsed.data.utm_source } : {}),
    ...(parsed.data.utm_medium ? { utm_medium: parsed.data.utm_medium } : {}),
    ...(parsed.data.utm_campaign ? { utm_campaign: parsed.data.utm_campaign } : {}),
    ...(parsed.data.utm_content ? { utm_content: parsed.data.utm_content } : {}),
    ...(parsed.data.ad_id ? { ad_id: parsed.data.ad_id } : {}),
  };
  const hasUtmColumns = Object.keys(utmColumns).length > 0;

  // Upsert lógico do contato no workspace
  let contactId: string | null = null;
  let isNewContact = false;

  if (cleanPhone) {
    const { data: existing } = await db
      .from("contacts")
      .select("id, fields")
      .eq("workspace_id", wsId)
      .eq("phone_number", cleanPhone)
      .limit(1)
      .maybeSingle();

    if (existing?.id) {
      contactId = String(existing.id);
      const prevFields = (existing.fields as Record<string, unknown> | null) ?? {};
      const baseUpdate = {
        name: parsed.data.name,
        ...(parsed.data.email ? { email: parsed.data.email } : {}),
        interest: parsed.data.interest,
        lead_source: parsed.data.source || "site",
        consent_marketing: true,
        last_interaction_at: nowIso,
        fields: {
          ...prevFields,
          ...(parsed.data.unit ? { unit: parsed.data.unit } : {}),
          ...utmColumns,
        },
      };
      const { error: uErr } = await db
        .from("contacts")
        .update(hasUtmColumns ? { ...baseUpdate, ...utmColumns } : baseUpdate)
        .eq("id", contactId)
        .eq("workspace_id", wsId);
      if (uErr && hasUtmColumns && isMissingMetaAdsSchemaError(uErr)) {
        await db.from("contacts").update(baseUpdate).eq("id", contactId).eq("workspace_id", wsId);
      }
    }
  }

  if (!contactId) {
    const baseInsert = {
      workspace_id: wsId,
      channel: "site",
      origin: "site",
      name: parsed.data.name,
      phone_number: cleanPhone || parsed.data.phone,
      email: parsed.data.email || null,
      interest: parsed.data.interest,
      lead_source: parsed.data.source || "site",
      consent_marketing: true,
      tags: parsed.data.unit ? [`unidade:${parsed.data.unit}`] : [],
      fields: {
        ...(parsed.data.unit ? { unit: parsed.data.unit } : {}),
        ...utmColumns,
      },
      last_interaction_at: nowIso,
    };
    let { data: created, error: cErr } = await db
      .from("contacts")
      .insert(hasUtmColumns ? { ...baseInsert, ...utmColumns } : baseInsert)
      .select("id")
      .single();
    if (cErr && hasUtmColumns && isMissingMetaAdsSchemaError(cErr)) {
      const retry = await db.from("contacts").insert(baseInsert).select("id").single();
      created = retry.data;
      cErr = retry.error;
    }
    if (cErr || !created) {
      return NextResponse.json({ error: "Falha ao registrar contato." }, { status: 500, headers: corsHeaders });
    }
    contactId = String(created.id);
    isNewContact = true;
  }

  // Garante conversa do canal 'site'
  let conversationId: string | null = null;
  const { data: existingConv } = await db
    .from("conversations")
    .select("id")
    .eq("contact_id", contactId)
    .maybeSingle();

  if (existingConv?.id) {
    conversationId = String(existingConv.id);
  } else {
    const { data: newConv } = await db
      .from("conversations")
      .insert({
        workspace_id: wsId,
        contact_id: contactId,
        channel: "site",
        status: "bot",
        area: "commercial",
        conv_tags: applyAreaTag([], "commercial"),
        last_message_at: nowIso,
        last_message_preview: `Lead via ${parsed.data.source}: ${parsed.data.interest}`.slice(0, 140),
        unread_count: 1,
      })
      .select("id")
      .single();
    conversationId = newConv?.id ? String(newConv.id) : null;
  }

  if (conversationId) {
    await db.from("messages").insert({
      workspace_id: wsId,
      conversation_id: conversationId,
      direction: "in",
      source: "user",
      kind: "text",
      text: `Interesse: ${parsed.data.interest}${parsed.data.unit ? ` | Unidade: ${parsed.data.unit}` : ""}`,
    });
  }

  // Dispara card automático (P2) e automações contact_created de forma isolada
  let dealId: string | null = null;
  try {
    const wsSettings = await loadWorkspaceSettingsCached(wsId);
    const dealRes = await ensureAutoDealForContact({
      workspaceId: wsId,
      contactId,
      conversationId,
      channel: "site",
      area: "commercial",
      contactName: parsed.data.name,
      settings: wsSettings,
    });
    dealId = dealRes.dealId ?? null;
    if (dealId && hasUtmColumns) {
      try {
        const { error: dealUtmErr } = await db
          .from("deals")
          .update(utmColumns)
          .eq("id", dealId)
          .eq("workspace_id", wsId);
        if (dealUtmErr && !isMissingMetaAdsSchemaError(dealUtmErr)) {
          console.warn("[api/public/leads] falha ao gravar UTM no negócio:", dealUtmErr.message);
        }
      } catch {
        // fallback silencioso se migration 0038 ainda não aplicada
      }
    }
  } catch (err) {
    console.warn("[api/public/leads] erro isolado em ensureAutoDealForContact:", err);
  }

  try {
    await refreshContactLeadScore(wsId, contactId);
  } catch (err) {
    console.warn("[api/public/leads] erro isolado em refreshContactLeadScore:", err);
  }

  if (isNewContact) {
    try {
      await runAutomations(
        wsId,
        "contact_created",
        {
          id: contactId,
          name: parsed.data.name,
          phone_number: cleanPhone || parsed.data.phone,
          email: parsed.data.email || null,
          channel: "site",
          origin: "site",
          interest: parsed.data.interest,
          unit: parsed.data.unit || null,
        },
        { entityType: "contact", entityId: contactId },
      );
    } catch (err) {
      console.warn("[api/public/leads] erro isolado em contact_created:", err);
    }
  }

  return NextResponse.json(
    { ok: true, contactId, conversationId, dealId },
    { status: 201, headers: corsHeaders },
  );
}
