import "server-only";
import { admin } from "@/lib/supabase/admin";
import { notify } from "@/lib/crm/audit";
import { buildAppointmentIcs, formatSaoPauloDateTime } from "@/lib/calendar/invite";
import { sendAppointmentInviteEmail } from "@/lib/calendar/email";
import { isSendableEmail, sendCompanyEmail } from "@/lib/email/workspace-mailer";
import { normalizePhoneE164 } from "@/lib/dashboard/roles";
import { resolveMeetingRoutingDecision } from "@/lib/dashboard/meeting-routing";
import {
  computeFormAnalytics,
  getVisibleFields,
  isAnswerFilled,
  parseBooleanAnswer,
  parseFlexibleDateTime,
  type FormAnswersMap,
} from "./engine";
import type {
  ChannelFormTriggerRecord,
  CrmFormRecord,
  CrmFormSubmissionRecord,
  FormAnalyticsSummary,
  FormFieldDef,
  FormSettings,
} from "./types";

export const DEFAULT_MEETING_FORM_SLUG = "confirmacao-reuniao-comercial";

export const DEFAULT_MEETING_FIELDS: FormFieldDef[] = [
  {
    id: "f_scheduled_at",
    key: "scheduled_at",
    label: "Data e Horário",
    type: "datetime",
    placeholder: "Ex.: 23/12/2026 15:00",
    required: true,
    crm_mapping: "meeting.scheduled_at",
  },
  {
    id: "f_full_name",
    key: "full_name",
    label: "Nome Completo",
    type: "short_text",
    placeholder: "Seu nome completo",
    required: true,
    crm_mapping: "contact.name",
  },
  {
    id: "f_email",
    key: "email",
    label: "E-mail",
    type: "email",
    placeholder: "nome@empresa.com.br",
    required: true,
    crm_mapping: "contact.email",
  },
  {
    id: "f_phone",
    key: "phone",
    label: "Telefone (WhatsApp)",
    type: "phone",
    placeholder: "(13) 99999-9999",
    required: true,
    crm_mapping: "contact.phone_number",
  },
  {
    id: "f_has_brand",
    key: "has_brand",
    label: "Você já possui uma marca / operação própria?",
    type: "boolean",
    required: true,
    options: ["Sim, possuo marca", "Não possuo marca ainda"],
    crm_mapping: "meeting.has_brand",
  },
  {
    id: "f_brand_name",
    key: "brand_name",
    label: "Nome da Marca",
    type: "brand_autocomplete",
    placeholder: "Digite ou selecione na carteira de marcas...",
    required: true,
    crm_mapping: "meeting.brand_name",
    conditional: {
      depends_on_key: "has_brand",
      operator: "equals",
      value: "true",
    },
  },
  {
    id: "f_looking_for_franchise",
    key: "looking_for_franchise",
    label: "Está buscando uma franquia para investir?",
    type: "boolean",
    required: true,
    options: ["Sim, busco franquia", "Não, projeto independente"],
    crm_mapping: "meeting.looking_for_franchise",
    conditional: {
      depends_on_key: "has_brand",
      operator: "equals",
      value: "false",
    },
  },
];

export const DEFAULT_MEETING_SETTINGS: FormSettings = {
  default_delivery_mode: "block",
  intro_message:
    "Ótimo! Para confirmarmos sua reunião comercial, por favor me informe os dados abaixo:",
  success_message:
    "Reunião confirmada! Enviamos um e-mail com o convite e todos os detalhes para você e para o nosso executivo comercial.",
  auto_route_meeting: true,
  send_confirmation_email: true,
  send_ics_invite: true,
  notify_managers_on_unmatched: true,
  skip_known_fields: true,
};

/** Garante que o workspace possui o formulário padrão "Confirmação de Reunião Comercial". */
export async function ensureDefaultMeetingForm(workspaceId: string): Promise<void> {
  const db = admin();
  const { data: existing } = await db
    .from("crm_forms")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("slug", DEFAULT_MEETING_FORM_SLUG)
    .maybeSingle();

  if (existing) return;

  await db.from("crm_forms").insert({
    workspace_id: workspaceId,
    slug: DEFAULT_MEETING_FORM_SLUG,
    title: "Confirmação de Reunião Comercial",
    description: "Roteamento automático por marca ou distribuição prioritária (SLA 2h).",
    purpose: "meeting_confirmation",
    is_active: true,
    fields: DEFAULT_MEETING_FIELDS,
    settings: DEFAULT_MEETING_SETTINGS,
  });
}

export interface FormWithMetrics {
  form: CrmFormRecord;
  analytics: FormAnalyticsSummary;
  recent_submissions: CrmFormSubmissionRecord[];
  active_triggers_count: number;
}

export async function listWorkspaceFormsWithMetrics(
  workspaceId: string,
): Promise<{
  forms: FormWithMetrics[];
  triggers: ChannelFormTriggerRecord[];
}> {
  await ensureDefaultMeetingForm(workspaceId);
  const db = admin();

  const [formsRes, subsRes, triggersRes] = await Promise.all([
    db
      .from("crm_forms")
      .select("*")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    db
      .from("crm_form_submissions")
      .select("*")
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false })
      .limit(1000),
    db
      .from("channel_form_triggers")
      .select("*")
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false }),
  ]);

  const rawForms = (formsRes.data ?? []) as CrmFormRecord[];
  const rawSubs = (subsRes.data ?? []) as CrmFormSubmissionRecord[];
  const rawTriggers = (triggersRes.data ?? []) as ChannelFormTriggerRecord[];

  const subsByForm = new Map<string, CrmFormSubmissionRecord[]>();
  for (const s of rawSubs) {
    const arr = subsByForm.get(s.form_id) ?? [];
    arr.push(s);
    subsByForm.set(s.form_id, arr);
  }

  const triggerCountByForm = new Map<string, number>();
  for (const t of rawTriggers) {
    if (!t.is_active) continue;
    triggerCountByForm.set(t.form_id, (triggerCountByForm.get(t.form_id) ?? 0) + 1);
  }

  const forms: FormWithMetrics[] = rawForms.map((form) => {
    const subs = subsByForm.get(form.id) ?? [];
    return {
      form: {
        ...form,
        fields: Array.isArray(form.fields) ? form.fields : [],
        settings: form.settings && typeof form.settings === "object" ? form.settings : {},
      },
      analytics: computeFormAnalytics(
        { fields: Array.isArray(form.fields) ? form.fields : [] },
        subs,
      ),
      recent_submissions: subs.slice(0, 50),
      active_triggers_count: triggerCountByForm.get(form.id) ?? 0,
    };
  });

  return { forms, triggers: rawTriggers };
}

export async function getActiveFormBySlug(
  slug: string,
  workspaceId?: string | null,
): Promise<CrmFormRecord | null> {
  const db = admin();
  let query = db
    .from("crm_forms")
    .select("*")
    .eq("slug", slug)
    .eq("is_active", true)
    .is("deleted_at", null);

  if (workspaceId) query = query.eq("workspace_id", workspaceId);

  const { data } = await query.limit(1).maybeSingle();
  if (!data) return null;
  const f = data as CrmFormRecord;
  return {
    ...f,
    fields: Array.isArray(f.fields) ? f.fields : [],
    settings: f.settings && typeof f.settings === "object" ? f.settings : {},
  };
}

function getMappedValue(
  fields: FormFieldDef[],
  answers: FormAnswersMap,
  mapping: string,
): unknown {
  const f = fields.find((item) => item.crm_mapping === mapping);
  if (f && isAnswerFilled(answers[f.key])) return answers[f.key];
  return undefined;
}

export interface SubmitFormResult {
  ok: true;
  submissionId: string;
  meeting?: {
    id: string;
    route: "matched_executive" | "manager_distribution_box";
    status: "confirmed" | "pending_assignment";
    tag_label: string;
    executive_name?: string | null;
    email_sent_to: string[];
  } | null;
  message: string;
}

/**
 * Conclui uma submissão de formulário:
 * 1. Valida todos os campos visíveis obrigatórios.
 * 2. Atualiza/enriquece o contato no CRM pelos mapeamentos configurados.
 * 3. Se for confirmação de reunião, executa a Árvore de Decisão (Seção 5.2),
 *    persiste `crmv2_meetings` e envia e-mail de confirmação com `.ics` para o
 *    Executivo de Vendas e para o Lead.
 */
export async function submitFormSubmission(opts: {
  form: CrmFormRecord;
  answers: FormAnswersMap;
  submissionId?: string | null;
  contactId?: string | null;
  conversationId?: string | null;
  channel: "whatsapp" | "instagram" | "webchat" | "web" | "dashboard";
  channelAccountId?: string | null;
  deliveryMode: "block" | "step_by_step" | "link";
  triggerKey?: string | null;
}): Promise<SubmitFormResult | { ok: false; error: string }> {
  const db = admin();
  const visible = getVisibleFields(opts.form.fields, opts.answers);

  for (const field of visible) {
    if (field.required && !isAnswerFilled(opts.answers[field.key])) {
      return { ok: false, error: `Campo obrigatório não preenchido: "${field.label}".` };
    }
  }

  const now = new Date();
  const nowIso = now.toISOString();

  // Extrai campos mapeados
  const mappedName = String(
    getMappedValue(opts.form.fields, opts.answers, "contact.name") ??
      opts.answers.full_name ??
      "",
  ).trim();
  const mappedEmail = String(
    getMappedValue(opts.form.fields, opts.answers, "contact.email") ??
      opts.answers.email ??
      "",
  )
    .trim()
    .toLowerCase();
  const rawPhone = String(
    getMappedValue(opts.form.fields, opts.answers, "contact.phone_number") ??
      opts.answers.phone ??
      "",
  ).trim();
  const normalizedPhone = rawPhone ? normalizePhoneE164(rawPhone) : "";
  const mappedCompany = String(
    getMappedValue(opts.form.fields, opts.answers, "meeting.brand_name") ??
      getMappedValue(opts.form.fields, opts.answers, "contact.company") ??
      opts.answers.brand_name ??
      "",
  ).trim();

  // 1. Upsert / enriquece contato
  let contactId = opts.contactId || null;
  if (!contactId && normalizedPhone) {
    const digits = normalizedPhone.replace(/\D/g, "");
    const { data: byPhone } = await db
      .from("contacts")
      .select("id")
      .eq("workspace_id", opts.form.workspace_id)
      .or(`phone_number.eq.${normalizedPhone},phone_number.eq.${digits}`)
      .limit(1)
      .maybeSingle();
    if (byPhone) contactId = String(byPhone.id);
  }
  if (!contactId && mappedEmail) {
    const { data: byEmail } = await db
      .from("contacts")
      .select("id")
      .eq("workspace_id", opts.form.workspace_id)
      .ilike("email", mappedEmail)
      .limit(1)
      .maybeSingle();
    if (byEmail) contactId = String(byEmail.id);
  }

  if (contactId) {
    const patch: Record<string, unknown> = { last_interaction_at: nowIso };
    if (mappedName) patch.name = mappedName;
    if (mappedEmail) patch.email = mappedEmail;
    if (normalizedPhone) patch.phone_number = normalizedPhone;
    if (mappedCompany) patch.company = mappedCompany;
    await db
      .from("contacts")
      .update(patch)
      .eq("id", contactId)
      .eq("workspace_id", opts.form.workspace_id);
  } else if (mappedName || mappedEmail || normalizedPhone) {
    const { data: created } = await db
      .from("contacts")
      .insert({
        workspace_id: opts.form.workspace_id,
        channel:
          opts.channel === "instagram" || opts.channel === "webchat"
            ? opts.channel
            : "whatsapp",
        name: mappedName || "Lead Formulário",
        email: mappedEmail || null,
        phone_number: normalizedPhone || null,
        company: mappedCompany || null,
        lifecycle_stage: "mql",
        last_interaction_at: nowIso,
      })
      .select("id")
      .single();
    if (created) contactId = String(created.id);
  }

  // 2. Roteamento de reunião + envio de e-mail (.ics) para lead e executivo
  let meetingResult: SubmitFormResult["meeting"] = null;
  const shouldRouteMeeting =
    opts.form.purpose === "meeting_confirmation" ||
    Boolean(opts.form.settings.auto_route_meeting);

  if (shouldRouteMeeting && contactId) {
    const rawScheduledAt = String(
      getMappedValue(opts.form.fields, opts.answers, "meeting.scheduled_at") ??
        opts.answers.scheduled_at ??
        "",
    ).trim();
    const scheduledIso =
      parseFlexibleDateTime(rawScheduledAt) ??
      new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const rawHasBrand =
      getMappedValue(opts.form.fields, opts.answers, "meeting.has_brand") ??
      opts.answers.has_brand;
    const hasBrand =
      typeof rawHasBrand === "boolean"
        ? rawHasBrand
        : (parseBooleanAnswer(String(rawHasBrand ?? "")) ?? Boolean(mappedCompany));

    const rawFranchise =
      getMappedValue(opts.form.fields, opts.answers, "meeting.looking_for_franchise") ??
      opts.answers.looking_for_franchise;
    const lookingForFranchise =
      typeof rawFranchise === "boolean"
        ? rawFranchise
        : parseBooleanAnswer(String(rawFranchise ?? ""));

    const { data: brandRules } = await db
      .from("crmv2_brand_assignments")
      .select("id, brand_name, normalized_name, executive_user_id, is_active")
      .eq("workspace_id", opts.form.workspace_id)
      .eq("is_active", true);

    const decision = resolveMeetingRoutingDecision({
      hasBrand,
      brandName: hasBrand ? mappedCompany || null : null,
      lookingForFranchise: hasBrand ? null : lookingForFranchise,
      brandRules: (brandRules ?? []) as Array<{
        id: string;
        brand_name: string;
        normalized_name: string;
        executive_user_id: string;
        is_active: boolean;
      }>,
      now,
    });

    const { data: createdMeeting } = await db
      .from("crmv2_meetings")
      .insert({
        workspace_id: opts.form.workspace_id,
        contact_id: contactId,
        scheduled_at: scheduledIso,
        status: decision.status,
        has_brand: hasBrand,
        brand_name: hasBrand ? mappedCompany || null : null,
        looking_for_franchise: hasBrand ? null : lookingForFranchise,
        assigned_user_id: decision.assignedUserId,
        channel:
          opts.channel === "instagram" || opts.channel === "webchat"
            ? opts.channel
            : "whatsapp",
        notes: decision.tagLabel,
        sla_assign_due_at: decision.slaAssignDueAt,
      })
      .select("id")
      .single();

    const meetingId = createdMeeting ? String(createdMeeting.id) : "";
    const emailSentTo: string[] = [];
    let executiveName: string | null = null;
    let executiveEmail: string | null = null;

    if (decision.assignedUserId) {
      await Promise.all([
        db
          .from("contacts")
          .update({ owner_user_id: decision.assignedUserId })
          .eq("id", contactId)
          .eq("workspace_id", opts.form.workspace_id),
        opts.conversationId
          ? db
              .from("conversations")
              .update({ assigned_to: decision.assignedUserId })
              .eq("id", opts.conversationId)
              .eq("workspace_id", opts.form.workspace_id)
          : Promise.resolve(),
      ]);

      const { data: member } = await db
        .from("workspace_members")
        .select("display_name, email")
        .eq("workspace_id", opts.form.workspace_id)
        .eq("user_id", decision.assignedUserId)
        .maybeSingle();

      executiveName = member?.display_name?.trim() || "Executivo Comercial";
      executiveEmail = member?.email?.trim() || null;

      await notify(opts.form.workspace_id, {
        userId: decision.assignedUserId,
        type: "meeting_confirmed",
        title: `Nova reunião confirmada · ${mappedCompany || mappedName || "Lead"}`,
        body: `${mappedName || "Lead"} confirmou reunião para ${formatSaoPauloDateTime(scheduledIso)} via formulário.`,
        link: "/app",
        severity: "info",
      }).catch(() => undefined);
    } else if (opts.form.settings.notify_managers_on_unmatched !== false) {
      const { data: managers } = await db
        .from("workspace_members")
        .select("user_id, email, display_name, access_profile, role")
        .eq("workspace_id", opts.form.workspace_id)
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
          notify(opts.form.workspace_id, {
            userId: String(m.user_id),
            type: "meeting_pending_assignment",
            title: `Caixa de Distribuição (SLA 2h) · ${mappedName || "Lead"}`,
            body: `${decision.tagLabel}. Reunião para ${formatSaoPauloDateTime(scheduledIso)}.`,
            link: "/app",
            severity: "warning",
          }).catch(() => undefined),
        ),
      );
      if (targetManagers[0]?.email) {
        executiveEmail = String(targetManagers[0].email);
        executiveName = String(targetManagers[0].display_name || "Equipe Comercial");
      }
    }

    // Disparo real do e-mail de confirmação com .ics para o lead e executivo
    if (opts.form.settings.send_confirmation_email !== false && meetingId) {
      const whenFormatted = formatSaoPauloDateTime(scheduledIso);
      const startDt = new Date(scheduledIso);
      const endDt = new Date(startDt.getTime() + 45 * 60_000);
      const title = `Reunião Comercial — ${mappedCompany || mappedName || "Lead"}`;
      const organizerName = executiveName || "Equipe Comercial";

      const useIcs = opts.form.settings.send_ics_invite !== false;
      if (useIcs) {
        const icsContent = buildAppointmentIcs({
          uid: meetingId,
          title,
          description: [
            `Formulário: ${opts.form.title}`,
            `Classificação: ${decision.tagLabel}`,
            mappedName ? `Lead: ${mappedName}` : null,
            mappedEmail ? `E-mail: ${mappedEmail}` : null,
            normalizedPhone ? `Telefone: ${normalizedPhone}` : null,
            mappedCompany ? `Marca: ${mappedCompany}` : null,
          ]
            .filter(Boolean)
            .join("\n"),
          startTime: startDt,
          endTime: endDt,
          organizerName,
          organizerEmail: executiveEmail || "agenda@empresa.local",
          attendeeName: mappedName || "Lead",
          attendeeEmail: mappedEmail || null,
        });

        const delivery = await sendAppointmentInviteEmail({
          workspaceId: opts.form.workspace_id,
          title,
          whenFormatted,
          organizerName,
          organizerEmail: executiveEmail || "agenda@empresa.local",
          attendeeName: mappedName || "Lead",
          attendeeEmail: mappedEmail || null,
          icsContent,
        }).catch(() => null);

        if (delivery?.sent) emailSentTo.push(...delivery.recipients);
      } else {
        const recipients = [mappedEmail, executiveEmail].filter(isSendableEmail);
        if (recipients.length > 0) {
          const delivery = await sendCompanyEmail({
            workspaceId: opts.form.workspace_id,
            to: recipients,
            subject: `Confirmação de reunião: ${title} — ${whenFormatted}`,
            text: `Olá! Sua reunião "${title}" foi confirmada para ${whenFormatted} (horário de Brasília).`,
            fromName: organizerName,
          }).catch(() => null);
          if (delivery?.sent) emailSentTo.push(...delivery.recipients);
        }
      }
    }

    meetingResult = {
      id: meetingId,
      route: decision.route,
      status: decision.status,
      tag_label: decision.tagLabel,
      executive_name: executiveName,
      email_sent_to: emailSentTo,
    };
  }

  // 3. Salva ou finaliza crm_form_submissions (com snapshot de versão das perguntas)
  const formVersion = Number(opts.form.version ?? 1);
  const fieldsSnapshot = opts.form.fields;
  let submissionId = opts.submissionId || null;
  if (submissionId) {
    const { data: prev } = await db
      .from("crm_form_submissions")
      .select("sent_at, started_at")
      .eq("id", submissionId)
      .maybeSingle();
    const startRef = prev?.started_at || prev?.sent_at || nowIso;
    const durationSec = Math.max(
      0,
      Math.round((now.getTime() - new Date(startRef).getTime()) / 1000),
    );
    const updBase = {
      contact_id: contactId,
      meeting_id: meetingResult?.id || null,
      status: "completed",
      answers: opts.answers,
      completed_at: nowIso,
      duration_seconds: durationSec,
      metadata: {
        meeting_route: meetingResult?.route ?? null,
        tag_label: meetingResult?.tag_label ?? null,
        email_sent_to: meetingResult?.email_sent_to ?? [],
      },
      updated_at: nowIso,
    };
    const updWithSnap = await db
      .from("crm_form_submissions")
      .update({ ...updBase, form_version: formVersion, fields_snapshot: fieldsSnapshot })
      .eq("id", submissionId)
      .eq("workspace_id", opts.form.workspace_id);
    if (updWithSnap.error && /form_version|fields_snapshot|schema cache/i.test(updWithSnap.error.message ?? "")) {
      await db
        .from("crm_form_submissions")
        .update(updBase)
        .eq("id", submissionId)
        .eq("workspace_id", opts.form.workspace_id);
    }
  } else {
    const insBase = {
      workspace_id: opts.form.workspace_id,
      form_id: opts.form.id,
      contact_id: contactId,
      conversation_id: opts.conversationId || null,
      meeting_id: meetingResult?.id || null,
      channel: opts.channel,
      channel_account_id: opts.channelAccountId || null,
      delivery_mode: opts.deliveryMode,
      trigger_key: opts.triggerKey || "direct",
      status: "completed",
      answers: opts.answers,
      sent_at: nowIso,
      started_at: nowIso,
      completed_at: nowIso,
      duration_seconds: 0,
      metadata: {
        meeting_route: meetingResult?.route ?? null,
        tag_label: meetingResult?.tag_label ?? null,
        email_sent_to: meetingResult?.email_sent_to ?? [],
      },
    };
    let { data: inserted, error: insErr } = await db
      .from("crm_form_submissions")
      .insert({ ...insBase, form_version: formVersion, fields_snapshot: fieldsSnapshot })
      .select("id")
      .single();
    if (insErr && /form_version|fields_snapshot|schema cache/i.test(insErr.message ?? "")) {
      ({ data: inserted } = await db
        .from("crm_form_submissions")
        .insert(insBase)
        .select("id")
        .single());
    }
    submissionId = inserted ? String(inserted.id) : "";
  }

  const baseSuccess =
    opts.form.settings.success_message?.trim() ||
    "Obrigado! Suas respostas foram registradas com sucesso.";

  const emailNote =
    meetingResult && meetingResult.email_sent_to.length > 0
      ? `\n\nE-mail de confirmação enviado para: ${meetingResult.email_sent_to.join(", ")}.`
      : "";

  return {
    ok: true,
    submissionId: submissionId || "",
    meeting: meetingResult,
    message: `${baseSuccess}${emailNote}`,
  };
}
