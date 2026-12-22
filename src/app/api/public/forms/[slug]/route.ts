import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { getActiveFormBySlug, submitFormSubmission } from "@/lib/forms/server";
import type { FormAnswersMap } from "@/lib/forms/engine";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params;
    const token = request.nextUrl.searchParams.get("t")?.trim() || null;
    const wsParam = request.nextUrl.searchParams.get("workspace_id")?.trim() || null;

    const db = admin();
    let submissionId: string | null = null;
    let prefilled: FormAnswersMap = {};
    let resolvedWorkspaceId = wsParam;

    if (token) {
      const { data: sub } = await db
        .from("crm_form_submissions")
        .select("id, workspace_id, answers")
        .filter("metadata->>token", "eq", token)
        .limit(1)
        .maybeSingle();
      if (sub) {
        submissionId = String(sub.id);
        resolvedWorkspaceId = String(sub.workspace_id);
        prefilled = (sub.answers as FormAnswersMap) ?? {};
      }
    }

    const form = await getActiveFormBySlug(slug, resolvedWorkspaceId);
    if (!form) {
      return NextResponse.json({ ok: false, error: "Formulário não encontrado ou inativo." }, { status: 404 });
    }

    const { data: brands } = await db
      .from("crmv2_brand_assignments")
      .select("brand_name")
      .eq("workspace_id", form.workspace_id)
      .eq("is_active", true)
      .order("brand_name", { ascending: true })
      .limit(200);

    return NextResponse.json({
      ok: true,
      form: {
        id: form.id,
        slug: form.slug,
        title: form.title,
        description: form.description,
        purpose: form.purpose,
        fields: form.fields,
        success_message: form.settings.success_message ?? null,
      },
      submission_id: submissionId,
      prefilled,
      brands: (brands ?? []).map((b) => String(b.brand_name)),
    });
  } catch (err) {
    console.error("[GET /api/public/forms/[slug]]", err);
    return NextResponse.json({ ok: false, error: "Erro ao carregar formulário." }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params;
    const body = (await request.json().catch(() => null)) as {
      answers?: FormAnswersMap;
      token?: string | null;
      workspace_id?: string | null;
      channel?: string | null;
    } | null;

    if (!body || !body.answers || typeof body.answers !== "object") {
      return NextResponse.json({ ok: false, error: "Respostas inválidas." }, { status: 400 });
    }

    const db = admin();
    let submissionId: string | null = null;
    let contactId: string | null = null;
    let conversationId: string | null = null;
    let workspaceId = body.workspace_id ?? null;
    let channel: "whatsapp" | "instagram" | "webchat" | "web" = "web";

    if (body.token) {
      const { data: sub } = await db
        .from("crm_form_submissions")
        .select("id, workspace_id, contact_id, conversation_id, channel")
        .filter("metadata->>token", "eq", body.token)
        .limit(1)
        .maybeSingle();
      if (sub) {
        submissionId = String(sub.id);
        workspaceId = String(sub.workspace_id);
        contactId = sub.contact_id ? String(sub.contact_id) : null;
        conversationId = sub.conversation_id ? String(sub.conversation_id) : null;
        if (sub.channel === "whatsapp" || sub.channel === "instagram" || sub.channel === "webchat") {
          channel = sub.channel;
        }
      }
    }

    const form = await getActiveFormBySlug(slug, workspaceId);
    if (!form) {
      return NextResponse.json({ ok: false, error: "Formulário não encontrado ou inativo." }, { status: 404 });
    }

    const result = await submitFormSubmission({
      form,
      answers: body.answers,
      submissionId,
      contactId,
      conversationId,
      channel,
      deliveryMode: "link",
      triggerKey: body.token ? "channel_link" : "public_web",
    });

    if (!result.ok) {
      return NextResponse.json(result, { status: 400 });
    }

    return NextResponse.json(result);
  } catch (err) {
    console.error("[POST /api/public/forms/[slug]]", err);
    return NextResponse.json({ ok: false, error: "Erro ao enviar formulário." }, { status: 500 });
  }
}
