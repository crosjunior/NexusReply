"use server";

import { admin } from "@/lib/supabase/admin";
import { normalizeEmail } from "@/lib/crm/import";
import { KICKOFF_QUESTIONS } from "@/lib/kickoff/questions";
import { normalizeKickoffProjectSlug, type KickoffAnswerItem } from "@/lib/kickoff/types";

export async function submitKickoffResponseAction(input: {
  projectSlug?: string;
  name: string;
  email: string;
  role: string;
  phone: string;
  answers: Record<string, string>;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    const projectSlug = normalizeKickoffProjectSlug(input.projectSlug);
    const name = input.name?.trim().slice(0, 160);
    const email = normalizeEmail(input.email);
    const role = input.role?.trim().slice(0, 120);
    const phone = input.phone?.trim().slice(0, 40);

    if (!name || !email || !role || !phone) {
      return { ok: false, error: "Preencha Nome completo, E-mail corporativo, Cargo/Área e Telefone/WhatsApp." };
    }

    const structuredAnswers: KickoffAnswerItem[] = [];
    for (const q of KICKOFF_QUESTIONS) {
      const val = (input.answers?.[q.id] ?? "").trim();
      if (!val) {
        return {
          ok: false,
          error: `A pergunta ${q.num} ("${q.label.slice(0, 60)}...") é obrigatória. Caso não se aplique, selecione "Não se aplica".`,
        };
      }
      structuredAnswers.push({
        id: q.id,
        section: q.sectionTitle,
        question: `${q.num}. ${q.label}`,
        answer: val,
      });
    }

    const { data, error } = await admin()
      .from("kickoff_responses")
      .insert({
        project_slug: projectSlug,
        name,
        email,
        role,
        phone,
        answers: structuredAnswers,
      })
      .select("id")
      .single();

    if (error || !data) {
      return { ok: false, error: error?.message || "Erro ao registrar respostas no banco de dados." };
    }

    return { ok: true, id: data.id as string };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro inesperado ao enviar formulário." };
  }
}
