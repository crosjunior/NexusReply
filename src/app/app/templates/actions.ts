"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { getCrmContext } from "@/lib/crm/context";

export type MessageTemplateChannel = "all" | "whatsapp" | "instagram" | "site";

export interface MessageTemplateRow {
  id: string;
  workspace_id: string;
  name: string;
  category: string;
  channel: MessageTemplateChannel;
  content: string;
  created_at: string;
  updated_at: string;
}

const TEMPLATE_COLUMNS = "id, workspace_id, name, category, channel, content, created_at, updated_at";

export async function listMessageTemplates(): Promise<{
  templates: MessageTemplateRow[];
  migrationPending: boolean;
}> {
  const ctx = await getCrmContext();
  if (!ctx.can("conversations", "R")) return { templates: [], migrationPending: false };
  const { data, error } = await admin()
    .from("message_templates")
    .select(TEMPLATE_COLUMNS)
    .eq("workspace_id", ctx.workspaceId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    return { templates: [], migrationPending: true };
  }
  return { templates: (data ?? []) as MessageTemplateRow[], migrationPending: false };
}

export async function saveMessageTemplateAction(input: {
  id?: string;
  name: string;
  category: string;
  channel: MessageTemplateChannel;
  content: string;
}) {
  const ctx = await getCrmContext();
  if (!ctx.can("conversations", "U")) {
    return { ok: false, error: "Seu perfil de acesso não permite editar templates." };
  }
  const { workspaceId } = await requireSession();
  const name = input.name.trim();
  const content = input.content.trim();
  if (!name || !content) {
    return { ok: false, error: "Nome e conteúdo do template são obrigatórios." };
  }

  const db = admin();
  const payload = {
    workspace_id: workspaceId,
    name,
    category: input.category.trim() || "Geral",
    channel: input.channel || "all",
    content,
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const { data, error } = await db
      .from("message_templates")
      .update(payload)
      .eq("id", input.id)
      .eq("workspace_id", workspaceId)
      .select("*")
      .single<MessageTemplateRow>();
    if (error) return { ok: false, error: error.message };
    revalidatePath("/app/templates");
    revalidatePath("/app/contacts");
    revalidatePath("/app/inbox");
    return { ok: true, template: data };
  }

  const { data, error } = await db
    .from("message_templates")
    .insert(payload)
    .select("*")
    .single<MessageTemplateRow>();
  if (error) return { ok: false, error: error.message };

  revalidatePath("/app/templates");
  revalidatePath("/app/contacts");
  revalidatePath("/app/inbox");
  return { ok: true, template: data };
}

export async function deleteMessageTemplateAction(id: string) {
  const ctx = await getCrmContext();
  if (!ctx.can("conversations", "U")) {
    return { ok: false, error: "Seu perfil de acesso não permite excluir templates." };
  }
  const { workspaceId } = await requireSession();
  const { error } = await admin()
    .from("message_templates")
    .delete()
    .eq("id", id)
    .eq("workspace_id", workspaceId);

  if (error) return { ok: false, error: error.message };
  revalidatePath("/app/templates");
  revalidatePath("/app/contacts");
  revalidatePath("/app/inbox");
  return { ok: true };
}

export async function seedStarterTemplatesAction() {
  const ctx = await getCrmContext();
  if (!ctx.can("conversations", "U")) {
    return { ok: false, error: "Seu perfil de acesso não permite criar templates iniciais." };
  }
  const { workspaceId } = await requireSession();
  const starters = [
    {
      workspace_id: workspaceId,
      name: "Boas-vindas",
      category: "Boas-vindas",
      channel: "all",
      content:
        "Olá {{primeiro_nome}}! Tudo bem? Obrigado pelo seu contato. Como posso ajudar você hoje?",
    },
    {
      workspace_id: workspaceId,
      name: "Apresentação Comercial",
      category: "Comercial",
      channel: "whatsapp",
      content:
        "Oi {{primeiro_nome}}, aqui é da equipe comercial! Vi seu interesse e gostaria de entender melhor o momento da {{empresa}} para te apresentar a melhor opção.",
    },
    {
      workspace_id: workspaceId,
      name: "Follow-up Rápido",
      category: "Follow-up",
      channel: "all",
      content:
        "Olá {{primeiro_nome}}, passando para saber se conseguiu avaliar nossa última conversa e se ficou alguma dúvida que eu possa esclarecer.",
    },
    {
      workspace_id: workspaceId,
      name: "Convite para Reunião",
      category: "Agendamento",
      channel: "whatsapp",
      content:
        "Oi {{primeiro_nome}}! Podemos agendar uma conversa rápida de 15 minutos esta semana para alinhar os detalhes? Qual melhor dia e horário para você?",
    },
  ];

  const { data, error } = await admin()
    .from("message_templates")
    .insert(starters)
    .select("*");
  if (error) return { ok: false, error: error.message };

  revalidatePath("/app/templates");
  revalidatePath("/app/contacts");
  revalidatePath("/app/inbox");
  return { ok: true, templates: (data ?? []) as MessageTemplateRow[] };
}
