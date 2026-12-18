import { NextRequest, NextResponse } from "next/server";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import { resolveCmsAllowedEmpreendimentos } from "@/lib/cms/recurrence-dashboard";
import {
  commitAuthorizedContactsCsv,
  parseAuthorizedContactsCsv,
} from "@/lib/security/authorized-contacts-csv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: { csvText?: string; mode?: "preview" | "commit" };
  try {
    body = (await req.json()) as { csvText?: string; mode?: "preview" | "commit" };
  } catch {
    return NextResponse.json({ error: "Payload JSON inválido." }, { status: 400 });
  }

  const csvText = typeof body.csvText === "string" ? body.csvText : "";
  const mode = body.mode === "commit" ? "commit" : "preview";

  if (!csvText.trim()) {
    return NextResponse.json({ error: "Informe o conteúdo CSV para validação." }, { status: 400 });
  }

  const allowed = await resolveCmsAllowedEmpreendimentos(auth);
  if (allowed.empreendimentos.length === 0) {
    return NextResponse.json(
      { error: "Nenhum empreendimento permitido encontrado para este usuário." },
      { status: 403 },
    );
  }

  const preview = parseAuthorizedContactsCsv(csvText, allowed.empreendimentos);

  if (mode === "preview") {
    return NextResponse.json({
      mode: "preview",
      ...preview,
    });
  }

  if (preview.validRows.length === 0) {
    return NextResponse.json(
      {
        error: "Nenhuma linha válida encontrada para importar.",
        mode: "commit",
        ...preview,
      },
      { status: 422 },
    );
  }

  const commitResult = await commitAuthorizedContactsCsv({
    workspaceId: auth.workspaceId,
    validRows: preview.validRows,
  });

  return NextResponse.json({
    mode: "commit",
    ...preview,
    commit: commitResult,
  });
}
