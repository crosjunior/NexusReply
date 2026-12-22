import "server-only";
import { randomBytes } from "crypto";
import { admin } from "@/lib/supabase/admin";
import {
  buildPrefilledAnswers,
  detectMeetingAcceptance,
  formatFormBlockMessage,
  formatFormLinkMessage,
  formatFormStepMessage,
  getMissingVisibleFields,
  isAnswerFilled,
  normalizeTextForMatch,
  parseBlockAnswers,
  parseSingleFieldAnswer,
  type FormAnswersMap,
} from "./engine";
import { submitFormSubmission } from "./server";
import type {
  ChannelFormTriggerRecord,
  CrmFormRecord,
  CrmFormSubmissionRecord,
} from "./types";

export interface ChannelFormTurnResult {
  handled: boolean;
  replyText?: string;
  submissionId?: string;
  completed?: boolean;
}

/**
 * Executa o ciclo de Formulários Omnichannel dentro de um canal (WhatsApp, Instagram, Webchat):
 * 1. Se houver submissão aberta (`sent` / `in_progress`) na conversa e o modo for
 *    `block` ou `step_by_step`, coleta e valida as respostas do usuário.
 * 2. Se não houver submissão aberta, verifica `channel_form_triggers` para disparar
 *    automaticamente quando o gatilho corresponder (`meeting_accepted`, `keyword`, etc.).
 */
export async function handleChannelFormTurn(opts: {
  workspaceId: string;
  channel: "whatsapp" | "instagram" | "webchat";
  accountId: string;
  contact: {
    id: string;
    name?: string | null;
    email?: string | null;
    phone_number?: string | null;
    company?: string | null;
  };
  conversationId: string;
  userMessage: string;
  lastAssistantMessage?: string | null;
  appUrl: string;
  isFirstContact?: boolean;
}): Promise<ChannelFormTurnResult> {
  const db = admin();
  const trimmed = opts.userMessage.trim();
  if (!trimmed) return { handled: false };

  // Permite cancelar coleta em andamento
  const normMsg = normalizeTextForMatch(trimmed);

  // 1. Verifica se existe submissão conversacional em aberto nesta conversa
  const { data: openSub } = await db
    .from("crm_form_submissions")
    .select("*")
    .eq("workspace_id", opts.workspaceId)
    .eq("conversation_id", opts.conversationId)
    .in("status", ["sent", "in_progress"])
    .in("delivery_mode", ["block", "step_by_step"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (openSub) {
    const sub = openSub as CrmFormSubmissionRecord;
    if (/^(cancelar|sair|parar|deixar pra depois)\b/.test(normMsg)) {
      await db
        .from("crm_form_submissions")
        .update({ status: "abandoned", updated_at: new Date().toISOString() })
        .eq("id", sub.id);
      return {
        handled: true,
        submissionId: sub.id,
        replyText: "Tudo bem, cancelei o preenchimento do formulário. Se quiser retomar depois, é só avisar!",
      };
    }

    const { data: formRow } = await db
      .from("crm_forms")
      .select("*")
      .eq("id", sub.form_id)
      .is("deleted_at", null)
      .maybeSingle();

    if (formRow) {
      const form: CrmFormRecord = {
        ...(formRow as CrmFormRecord),
        fields: Array.isArray(formRow.fields) ? formRow.fields : [],
        settings:
          formRow.settings && typeof formRow.settings === "object"
            ? formRow.settings
            : {},
      };

      const currentAnswers: FormAnswersMap = {
        ...((sub.answers as FormAnswersMap) ?? {}),
      };
      const missingBefore = getMissingVisibleFields(form.fields, currentAnswers, true);

      if (sub.delivery_mode === "step_by_step" && missingBefore.length > 0) {
        const currentField = missingBefore[0];
        const parsed = parseSingleFieldAnswer(trimmed, currentField);
        if (!parsed.ok) {
          return {
            handled: true,
            submissionId: sub.id,
            replyText: `${parsed.error}\n\n${formatFormStepMessage({
              field: currentField,
              stepNumber: Math.max(1, sub.current_step_index + 1),
              totalSteps: Math.max(1, missingBefore.length + sub.current_step_index),
            })}`,
          };
        }
        currentAnswers[currentField.key] = parsed.value;
      } else {
        const extracted = parseBlockAnswers(trimmed, missingBefore);
        for (const [k, v] of Object.entries(extracted)) {
          if (isAnswerFilled(v)) currentAnswers[k] = v;
        }
      }

      const missingAfter = getMissingVisibleFields(form.fields, currentAnswers, true);
      const nowIso = new Date().toISOString();

      if (missingAfter.length > 0) {
        await db
          .from("crm_form_submissions")
          .update({
            status: "in_progress",
            answers: currentAnswers,
            started_at: sub.started_at ?? nowIso,
            current_step_index: sub.current_step_index + 1,
            updated_at: nowIso,
          })
          .eq("id", sub.id);

        if (sub.delivery_mode === "step_by_step") {
          const total = Math.max(
            form.fields.length,
            sub.current_step_index + 1 + missingAfter.length,
          );
          return {
            handled: true,
            submissionId: sub.id,
            replyText: formatFormStepMessage({
              field: missingAfter[0],
              stepNumber: sub.current_step_index + 2,
              totalSteps: total,
            }),
          };
        }

        return {
          handled: true,
          submissionId: sub.id,
          replyText: formatFormBlockMessage({
            formTitle: form.title,
            fields: missingAfter,
            intro:
              "Perfeito! Só falta confirmar este(s) dado(s) para finalizarmos:",
            channel: opts.channel,
          }),
        };
      }

      // Todos os campos visíveis preenchidos -> submete e dispara e-mail .ics!
      const result = await submitFormSubmission({
        form,
        answers: currentAnswers,
        submissionId: sub.id,
        contactId: opts.contact.id,
        conversationId: opts.conversationId,
        channel: opts.channel,
        channelAccountId: opts.accountId,
        deliveryMode: sub.delivery_mode,
        triggerKey: sub.trigger_key,
      });

      if (!result.ok) {
        return {
          handled: true,
          submissionId: sub.id,
          replyText: result.error,
        };
      }

      return {
        handled: true,
        submissionId: result.submissionId,
        completed: true,
        replyText: result.message,
      };
    }
  }

  // 2. Busca gatilhos ativos configurados neste canal
  const { data: triggerRows } = await db
    .from("channel_form_triggers")
    .select("*")
    .eq("workspace_id", opts.workspaceId)
    .eq("channel", opts.channel)
    .eq("account_id", opts.accountId)
    .eq("is_active", true);

  const triggers = (triggerRows ?? []) as ChannelFormTriggerRecord[];
  if (triggers.length === 0) return { handled: false };

  const meetingAccepted = detectMeetingAcceptance(
    trimmed,
    opts.lastAssistantMessage,
  );

  const matchedTrigger = triggers.find((t) => {
    if (t.trigger_type === "meeting_accepted") return meetingAccepted;
    if (t.trigger_type === "first_contact") return Boolean(opts.isFirstContact);
    if (t.trigger_type === "keyword") {
      return (t.trigger_keywords ?? []).some((kw) => {
        const cleanKw = normalizeTextForMatch(kw);
        return cleanKw.length > 0 && normMsg.includes(cleanKw);
      });
    }
    return false;
  });

  if (!matchedTrigger) return { handled: false };

  const { data: formRow } = await db
    .from("crm_forms")
    .select("*")
    .eq("id", matchedTrigger.form_id)
    .eq("is_active", true)
    .is("deleted_at", null)
    .maybeSingle();

  if (!formRow) return { handled: false };

  const form: CrmFormRecord = {
    ...(formRow as CrmFormRecord),
    fields: Array.isArray(formRow.fields) ? formRow.fields : [],
    settings:
      formRow.settings && typeof formRow.settings === "object"
        ? formRow.settings
        : {},
  };

  const skipKnown = form.settings.skip_known_fields !== false;
  const prefilled = skipKnown ? buildPrefilledAnswers(form.fields, opts.contact) : {};
  const missing = getMissingVisibleFields(form.fields, prefilled, true);
  const token = randomBytes(12).toString("base64url");
  const nowIso = new Date().toISOString();

  const { data: createdSub } = await db
    .from("crm_form_submissions")
    .insert({
      workspace_id: opts.workspaceId,
      form_id: form.id,
      contact_id: opts.contact.id,
      conversation_id: opts.conversationId,
      channel: opts.channel,
      channel_account_id: opts.accountId,
      delivery_mode: matchedTrigger.delivery_mode,
      trigger_key: matchedTrigger.trigger_type,
      status: "sent",
      answers: prefilled,
      current_step_index: 0,
      metadata: { token },
      sent_at: nowIso,
    })
    .select("id")
    .single();

  const subId = createdSub ? String(createdSub.id) : undefined;
  const intro =
    matchedTrigger.intro_message?.trim() || form.settings.intro_message || null;

  if (matchedTrigger.delivery_mode === "link" || missing.length === 0) {
    const base = opts.appUrl.replace(/\/$/, "");
    const url = `${base}/f/${encodeURIComponent(form.slug)}?t=${encodeURIComponent(token)}`;
    return {
      handled: true,
      submissionId: subId,
      replyText: formatFormLinkMessage({
        formTitle: form.title,
        url,
        intro,
      }),
    };
  }

  if (matchedTrigger.delivery_mode === "step_by_step") {
    return {
      handled: true,
      submissionId: subId,
      replyText: formatFormStepMessage({
        field: missing[0],
        stepNumber: 1,
        totalSteps: missing.length,
        intro,
      }),
    };
  }

  return {
    handled: true,
    submissionId: subId,
    replyText: formatFormBlockMessage({
      formTitle: form.title,
      fields: missing,
      intro,
      channel: opts.channel,
    }),
  };
}
