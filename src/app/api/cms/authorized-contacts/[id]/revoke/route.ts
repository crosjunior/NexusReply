import { NextRequest, NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import { resolveCmsAllowedEmpreendimentos } from "@/lib/cms/recurrence-dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: "ID do contato é obrigatório." }, { status: 400 });
  }

  const db = admin();
  const { data: contact, error: selErr } = await db
    .from("contatos_autenticados")
    .select("id, workspace_id, empreendimento_id, email, nome")
    .eq("id", id)
    .eq("workspace_id", auth.workspaceId)
    .maybeSingle();

  if (selErr) {
    return NextResponse.json({ error: selErr.message }, { status: 500 });
  }
  if (!contact) {
    return NextResponse.json({ error: "Contato autorizado não encontrado." }, { status: 404 });
  }

  const allowed = await resolveCmsAllowedEmpreendimentos(auth);
  if (!allowed.isFullAccess && !allowed.allowedIds.includes(String(contact.empreendimento_id))) {
    return NextResponse.json(
      { error: "Você não tem permissão para revogar contatos deste empreendimento." },
      { status: 403 },
    );
  }

  const nowIso = new Date().toISOString();
  const { error: updErr } = await db
    .from("contatos_autenticados")
    .update({
      autorizado_chamados: false,
      revogado_em: nowIso,
      sessao_confiavel_ate: null,
      atualizado_em: nowIso,
    })
    .eq("id", id)
    .eq("workspace_id", auth.workspaceId);

  if (updErr) {
    return NextResponse.json({ error: updErr.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    id,
    autorizado_chamados: false,
    revogado_em: nowIso,
    sessao_confiavel_ate: null,
  });
}
