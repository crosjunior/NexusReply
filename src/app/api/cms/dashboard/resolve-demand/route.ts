import { NextRequest, NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import { resolveCmsAllowedEmpreendimentos } from "@/lib/cms/recurrence-dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: {
    demandId?: string;
    target?: "faq" | "diretorio";
    empreendimentoId?: string | null;
    title?: string;
    answerOrKeywords?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Payload JSON inválido." }, { status: 400 });
  }

  const demandId = body.demandId?.trim();
  const target = body.target === "diretorio" ? "diretorio" : "faq";
  const title = body.title?.trim();
  const answerOrKeywords = body.answerOrKeywords?.trim();

  if (!demandId || !title || !answerOrKeywords) {
    return NextResponse.json(
      { error: "demandId, title e answerOrKeywords são obrigatórios." },
      { status: 400 },
    );
  }

  const allowed = await resolveCmsAllowedEmpreendimentos(auth);
  const db = admin();

  const { data: demand, error: demErr } = await db
    .from("unanswered_demands")
    .select("id, empreendimento_id, question, status")
    .eq("id", demandId)
    .eq("workspace_id", auth.workspaceId)
    .maybeSingle();

  if (demErr) {
    return NextResponse.json({ error: demErr.message }, { status: 500 });
  }
  if (!demand) {
    return NextResponse.json({ error: "Demanda não encontrada." }, { status: 404 });
  }

  const empId =
    body.empreendimentoId?.trim() ||
    (demand.empreendimento_id ? String(demand.empreendimento_id) : null) ||
    allowed.allowedIds[0] ||
    null;

  if (empId && !allowed.isFullAccess && !allowed.allowedIds.includes(empId)) {
    return NextResponse.json(
      { error: "Você não tem permissão para publicar conteúdo neste empreendimento." },
      { status: 403 },
    );
  }

  let createdId: string | null = null;

  if (target === "faq") {
    // Descobre slugs do cms_sites vinculados ao empreendimento
    let siteSlugs: string[] = [];
    if (empId) {
      const { data: siteRow } = await db
        .from("cms_sites")
        .select("slug")
        .eq("empreendimento_id", empId)
        .maybeSingle();
      if (siteRow?.slug) {
        siteSlugs = [String(siteRow.slug)];
      } else {
        const emp = allowed.empreendimentos.find((e) => e.id === empId);
        if (emp?.slug) siteSlugs = [emp.slug];
      }
    }

    // Garante que a coleção `faq` exista antes de inserir em `cms_items`
    const { data: faqCol } = await db
      .from("cms_collections")
      .select("key")
      .eq("key", "faq")
      .maybeSingle();

    if (!faqCol) {
      await db.from("cms_collections").insert({
        key: "faq",
        name: "FAQ",
        icon: "❓",
        sort: 90,
      });
    }

    const { data: insertedFaq, error: faqErr } = await db
      .from("cms_items")
      .insert({
        collection: "faq",
        title,
        data: {
          pergunta: title,
          resposta: answerOrKeywords,
          origem_demanda_id: demandId,
        },
        sites: siteSlugs,
        status: "published",
        updated_by: auth.email,
      })
      .select("id")
      .single();

    if (faqErr) {
      return NextResponse.json({ error: `Falha ao criar FAQ: ${faqErr.message}` }, { status: 500 });
    }
    createdId = insertedFaq?.id ? String(insertedFaq.id) : null;
  } else {
    if (!empId) {
      return NextResponse.json(
        { error: "Selecione um empreendimento para adicionar palavra-chave ao diretório." },
        { status: 400 },
      );
    }

    const keywords = answerOrKeywords
      .split(/[,;\n]+/)
      .map((k) => k.trim())
      .filter(Boolean);

    // Tenta localizar item existente no diretório pelo nome para enriquecer palavras_chave
    const { data: existingDir } = await db
      .from("diretorio_itens")
      .select("id, palavras_chave, apelidos_busca")
      .eq("workspace_id", auth.workspaceId)
      .eq("empreendimento_id", empId)
      .ilike("nome", title)
      .limit(1)
      .maybeSingle();

    if (existingDir?.id) {
      const mergedKeywords = Array.from(
        new Set([...(Array.isArray(existingDir.palavras_chave) ? existingDir.palavras_chave : []), ...keywords]),
      );
      const { error: updDirErr } = await db
        .from("diretorio_itens")
        .update({
          palavras_chave: mergedKeywords,
          atualizado_em: new Date().toISOString(),
        })
        .eq("id", existingDir.id);
      if (updDirErr) {
        return NextResponse.json({ error: updDirErr.message }, { status: 500 });
      }
      createdId = String(existingDir.id);
    } else {
      const { data: insDir, error: insDirErr } = await db
        .from("diretorio_itens")
        .insert({
          workspace_id: auth.workspaceId,
          empreendimento_id: empId,
          nome: title,
          categoria: "Geral",
          palavras_chave: keywords,
          descricao_curta: keywords.join(", "),
          origem_dados: "manual",
          ativo: true,
        })
        .select("id")
        .single();
      if (insDirErr) {
        return NextResponse.json({ error: insDirErr.message }, { status: 500 });
      }
      createdId = insDir?.id ? String(insDir.id) : null;
    }
  }

  const { error: resolveErr } = await db
    .from("unanswered_demands")
    .update({ status: "resolved" })
    .eq("id", demandId)
    .eq("workspace_id", auth.workspaceId);

  if (resolveErr) {
    return NextResponse.json({ error: resolveErr.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    demandId,
    target,
    createdId,
    status: "resolved",
  });
}
