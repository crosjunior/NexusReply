import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { getSessionContext } from "@/lib/supabase/server";
import { normalizeBrandName, normalizePhoneE164 } from "@/lib/dashboard/roles";
import { resolveMeetingRoutingDecision } from "@/lib/dashboard/meeting-routing";
import { notify } from "@/lib/crm/audit";
import {
  buildPublicExecutiveCard,
  type PublicExecutiveCard,
} from "@/lib/meetings/executive-card";

async function loadPublicExecutiveCard(
  workspaceId: string,
  userId: string,
): Promise<PublicExecutiveCard | null> {
  const db = admin();
  const [memberRes, profRes] = await Promise.all([
    db
      .from("workspace_members")
      .select("display_name, job_title, email")
      .eq("workspace_id", workspaceId)
      .eq("user_id", userId)
      .maybeSingle(),
    (async () => {
      const r = await db
        .from("user_profiles")
        .select("full_name, job_title, department, avatar_url, bio, phone, email, public_profile_consent")
        .eq("user_id", userId)
        .maybeSingle();
      if (!r.error) return r;
      return db
        .from("user_profiles")
        .select("full_name, job_title, department, avatar_url, bio, phone, email")
        .eq("user_id", userId)
        .maybeSingle();
    })(),
  ]);

  const prof = profRes.data as Record<string, unknown> | null;
  const mem = memberRes.data as Record<string, unknown> | null;
  const fullName = String(prof?.full_name || mem?.display_name || mem?.email || "").trim();
  if (!fullName) return null;

  return buildPublicExecutiveCard({
    fullName,
    jobTitle: (prof?.job_title as string | null) ?? (mem?.job_title as string | null) ?? null,
    department: (prof?.department as string | null) ?? null,
    avatarUrl: (prof?.avatar_url as string | null) ?? null,
    bio: (prof?.bio as string | null) ?? null,
    phone: (prof?.phone as string | null) ?? null,
    email: (prof?.email as string | null) ?? (mem?.email as string | null) ?? null,
    publicProfileConsent:
      typeof prof?.public_profile_consent === "boolean" ? prof.public_profile_consent : false,
  });
}

export const dynamic = "force-dynamic";

const ConfirmMeetingSchema = z
  .object({
    meeting_id: z.string().uuid().optional(),
    workspace_id: z.string().uuid().optional(),
    workspace_slug: z.string().trim().min(1).max(120).optional(),
    contact_id: z.string().uuid().optional(),
    deal_id: z.string().uuid().optional(),
    scheduled_at: z.string().refine((v) => !Number.isNaN(Date.parse(v)), {
      message: "Data/horário inválido para a reunião.",
    }),
    full_name: z.string().trim().min(2, "Informe o nome completo."),
    email: z.string().trim().email("Informe um e-mail válido."),
    phone: z.string().trim().min(8, "Informe um telefone válido."),
    has_brand: z.boolean(),
    brand_name: z.string().trim().max(160).optional().nullable(),
    looking_for_franchise: z.boolean().optional().nullable(),
    channel: z.string().trim().max(40).optional(),
    meeting_url: z.string().trim().url().optional().nullable(),
    notes: z.string().trim().max(1000).optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (val.has_brand && (!val.brand_name || val.brand_name.trim().length < 2)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["brand_name"],
        message: "Informe o nome da marca quando possuir marca própria.",
      });
    }
    if (!val.has_brand && typeof val.looking_for_franchise !== "boolean") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["looking_for_franchise"],
        message: "Informe se está buscando uma franquia.",
      });
    }
  });

async function resolveTargetWorkspaceId(opts: {
  explicitWorkspaceId?: string;
  workspaceSlug?: string;
  meetingId?: string;
}): Promise<string | null> {
  const db = admin();

  if (opts.meetingId) {
    const { data: existing } = await db
      .from("crmv2_meetings")
      .select("workspace_id")
      .eq("id", opts.meetingId)
      .maybeSingle();
    if (existing?.workspace_id) return String(existing.workspace_id);
  }

  const session = await getSessionContext().catch(() => null);
  if (session?.workspaceId) {
    if (!opts.explicitWorkspaceId || opts.explicitWorkspaceId === session.workspaceId) {
      return session.workspaceId;
    }
    const allowed = session.accessibleCompanies?.some((c) => c.workspaceId === opts.explicitWorkspaceId);
    if (allowed) return opts.explicitWorkspaceId;
  }

  if (opts.explicitWorkspaceId) {
    const { data: ws } = await db
      .from("workspaces")
      .select("id")
      .eq("id", opts.explicitWorkspaceId)
      .maybeSingle();
    if (ws?.id) return String(ws.id);
  }

  if (opts.workspaceSlug) {
    const { data: ws } = await db
      .from("workspaces")
      .select("id")
      .eq("slug", opts.workspaceSlug.toLowerCase())
      .maybeSingle();
    if (ws?.id) return String(ws.id);
  }

  // Fallback para o workspace ativo principal (quando formulário público não envia slug)
  const { data: activeWs } = await db
    .from("workspaces")
    .select("id")
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return activeWs?.id ? String(activeWs.id) : null;
}

/** GET /api/v1/meetings/confirm — Retorna sugestões de marcas ativas para autocomplete do formulário. */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const workspaceId = await resolveTargetWorkspaceId({
    explicitWorkspaceId: url.searchParams.get("workspace_id") || undefined,
    workspaceSlug: url.searchParams.get("slug") || undefined,
    meetingId: url.searchParams.get("meeting_id") || undefined,
  });
  if (!workspaceId) {
    return NextResponse.json({ ok: true, brands: [] });
  }

  const db = admin();
  const meetingIdParam = url.searchParams.get("meeting_id") || undefined;
  const [{ data }, meetingRes] = await Promise.all([
    db
      .from("crmv2_brand_assignments")
      .select("brand_name")
      .eq("workspace_id", workspaceId)
      .eq("is_active", true)
      .order("brand_name", { ascending: true })
      .limit(150),
    meetingIdParam
      ? db
          .from("crmv2_meetings")
          .select("assigned_user_id")
          .eq("id", meetingIdParam)
          .eq("workspace_id", workspaceId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const assignedId = (meetingRes.data as { assigned_user_id?: string | null } | null)?.assigned_user_id;
  const executive = assignedId ? await loadPublicExecutiveCard(workspaceId, assignedId) : null;

  return NextResponse.json({
    ok: true,
    workspace_id: workspaceId,
    brands: (data ?? []).map((r) => String(r.brand_name)),
    executive,
  });
}

/**
 * POST /api/v1/meetings/confirm
 * Motor de Roteamento de Reuniões por Marca (Seção 5.2):
 * - Match em crmv2_brand_assignments -> agenda do executivo (status = 'confirmed')
 * - Sem match / sem marca -> Caixa de Distribuição do Gerente Comercial (status = 'pending_assignment', SLA 2h)
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = ConfirmMeetingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: parsed.error.issues[0]?.message ?? "Dados do formulário inválidos.",
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const payload = parsed.data;
    const workspaceId = await resolveTargetWorkspaceId({
      explicitWorkspaceId: payload.workspace_id,
      workspaceSlug: payload.workspace_slug,
      meetingId: payload.meeting_id,
    });
    if (!workspaceId) {
      return NextResponse.json({ ok: false, error: "Empreendimento/workspace não identificado." }, { status: 404 });
    }

    const db = admin();
    const now = new Date();
    const nowIso = now.toISOString();
    const phoneE164 = normalizePhoneE164(payload.phone);
    const emailNorm = payload.email.toLowerCase();
    const cleanBrandName = payload.has_brand ? payload.brand_name?.trim() || null : null;
    const normalizedBrand = cleanBrandName ? normalizeBrandName(cleanBrandName) : null;

    // 1. Consulta regras ativas de marca no workspace
    let brandRules: Array<{
      id: string;
      brand_name: string;
      normalized_name: string;
      executive_user_id: string;
      is_active: boolean;
    }> = [];

    if (payload.has_brand && normalizedBrand) {
      const { data: rules } = await db
        .from("crmv2_brand_assignments")
        .select("id, brand_name, normalized_name, executive_user_id, is_active")
        .eq("workspace_id", workspaceId)
        .eq("normalized_name", normalizedBrand)
        .eq("is_active", true)
        .limit(1);
      brandRules = (rules ?? []) as typeof brandRules;
    }

    const decision = resolveMeetingRoutingDecision({
      hasBrand: payload.has_brand,
      brandName: cleanBrandName,
      lookingForFranchise: payload.looking_for_franchise ?? null,
      brandRules,
      now,
    });

    // 2. Localiza ou cria o contato em public.contacts
    let contactId = payload.contact_id ?? null;
    if (!contactId) {
      const { data: existingByEmail } = await db
        .from("contacts")
        .select("id")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .or(`email.eq.${emailNorm},phone_number.eq.${phoneE164}`)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (existingByEmail?.id) contactId = String(existingByEmail.id);
    }

    const contactPatch: Record<string, unknown> = {
      name: payload.full_name,
      email: emailNorm,
      phone_number: phoneE164,
      company: cleanBrandName ?? (payload.looking_for_franchise ? "Busca Franquia" : undefined),
      interest: decision.tagLabel,
      updated_at: nowIso,
    };
    if (decision.assignedUserId) {
      contactPatch.owner_user_id = decision.assignedUserId;
    }

    if (contactId) {
      await db
        .from("contacts")
        .update(contactPatch)
        .eq("id", contactId)
        .eq("workspace_id", workspaceId);
    } else {
      const { data: insertedContact, error: contactErr } = await db
        .from("contacts")
        .insert({
          workspace_id: workspaceId,
          channel: payload.channel || "site",
          lifecycle_stage: "sql",
          lead_status: "qualified",
          ...contactPatch,
        })
        .select("id")
        .single();
      if (contactErr || !insertedContact) {
        return NextResponse.json(
          { ok: false, error: contactErr?.message ?? "Falha ao registrar contato da reunião." },
          { status: 500 },
        );
      }
      contactId = String(insertedContact.id);
    }

    // 3. Se houve match de executivo, sincroniza negócio (deal) e conversas abertas do contato
    let dealId = payload.deal_id ?? null;
    if (!dealId) {
      const { data: openDeal } = await db
        .from("deals")
        .select("id")
        .eq("workspace_id", workspaceId)
        .eq("contact_id", contactId)
        .eq("status", "open")
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (openDeal?.id) dealId = String(openDeal.id);
    }

    if (decision.assignedUserId) {
      if (dealId) {
        await db
          .from("deals")
          .update({ owner_user_id: decision.assignedUserId, updated_at: nowIso })
          .eq("id", dealId)
          .eq("workspace_id", workspaceId);
      }
      await db
        .from("conversations")
        .update({ assigned_to: decision.assignedUserId })
        .eq("workspace_id", workspaceId)
        .eq("contact_id", contactId)
        .neq("status", "closed");
    }

    // 4. Grava ou atualiza o registro em crmv2_meetings
    const meetingRecord = {
      workspace_id: workspaceId,
      contact_id: contactId,
      deal_id: dealId,
      scheduled_at: new Date(payload.scheduled_at).toISOString(),
      status: decision.status,
      has_brand: payload.has_brand,
      brand_name: cleanBrandName,
      looking_for_franchise: payload.has_brand ? null : Boolean(payload.looking_for_franchise),
      assigned_user_id: decision.assignedUserId,
      channel: payload.channel || "webchat",
      meeting_url: payload.meeting_url ?? null,
      notes: payload.notes ?? decision.tagLabel,
      sla_assign_due_at: decision.slaAssignDueAt,
      form_submitted_at: nowIso,
      updated_at: nowIso,
    };

    let meetingId = payload.meeting_id ?? null;
    if (meetingId) {
      const { data: updated, error: updErr } = await db
        .from("crmv2_meetings")
        .update(meetingRecord)
        .eq("id", meetingId)
        .eq("workspace_id", workspaceId)
        .select("id, status, assigned_user_id, sla_assign_due_at, scheduled_at")
        .single();
      if (updErr || !updated) {
        return NextResponse.json(
          { ok: false, error: updErr?.message ?? "Reunião não encontrada para confirmação." },
          { status: 404 },
        );
      }
      meetingId = String(updated.id);
    } else {
      const { data: created, error: insErr } = await db
        .from("crmv2_meetings")
        .insert(meetingRecord)
        .select("id")
        .single();
      if (insErr || !created) {
        return NextResponse.json(
          { ok: false, error: insErr?.message ?? "Falha ao salvar reunião." },
          { status: 500 },
        );
      }
      meetingId = String(created.id);
    }

    // 5. Dispara notificação interna para o executivo (Caso A) ou gerentes comerciais (Caso B)
    if (decision.route === "matched_executive" && decision.assignedUserId) {
      await notify(workspaceId, {
        userId: decision.assignedUserId,
        type: "meeting_confirmed",
        title: `Nova reunião confirmada · ${cleanBrandName ?? payload.full_name}`,
        body: `${payload.full_name} confirmou reunião via formulário. Marca vinculada automaticamente à sua carteira.`,
        link: "/app",
        severity: "info",
      }).catch(() => undefined);
    } else {
      const { data: managers } = await db
        .from("workspace_members")
        .select("user_id, access_profile, role")
        .eq("workspace_id", workspaceId)
        .eq("status", "active");
      const targetManagers = (managers ?? []).filter((m) => {
        const p = String(m.access_profile ?? "").toLowerCase();
        return (
          p === "commercial_manager" ||
          p === "gestor" ||
          p === "coordenador" ||
          p === "administrador" ||
          m.role === "owner" ||
          m.role === "admin"
        );
      });
      await Promise.all(
        targetManagers.slice(0, 6).map((m) =>
          notify(workspaceId, {
            userId: String(m.user_id),
            type: "meeting_pending_assignment",
            title: `Caixa de Distribuição (SLA 2h) · ${payload.full_name}`,
            body: `${decision.tagLabel}. Atribua a um Executivo Comercial dentro do SLA de 2 horas.`,
            link: "/app",
            severity: "warning",
          }).catch(() => undefined),
        ),
      );
    }

    const executive = decision.assignedUserId
      ? await loadPublicExecutiveCard(workspaceId, decision.assignedUserId)
      : null;

    return NextResponse.json({
      ok: true,
      meeting: {
        id: meetingId,
        workspace_id: workspaceId,
        contact_id: contactId,
        deal_id: dealId,
        status: decision.status,
        route: decision.route,
        assigned_user_id: decision.assignedUserId,
        sla_assign_due_at: decision.slaAssignDueAt,
        tag_label: decision.tagLabel,
        scheduled_at: meetingRecord.scheduled_at,
        executive,
      },
    });
  } catch (err) {
    console.error("[POST /api/v1/meetings/confirm]", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Erro ao processar confirmação da reunião." },
      { status: 500 },
    );
  }
}
