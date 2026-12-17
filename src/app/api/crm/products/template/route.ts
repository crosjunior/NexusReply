import { NextResponse, type NextRequest } from "next/server";
import { assertCan, getCrmContext } from "@/lib/crm/context";
import {
  buildProductImportTemplateCsv,
  buildProductImportTemplateXlsx,
} from "@/lib/crm/products-import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "products", "R");

    const format = (req.nextUrl.searchParams.get("format") ?? "xlsx").toLowerCase();

    if (format === "csv") {
      const csv = buildProductImportTemplateCsv();
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="modelo-importacao-produtos-servicos.csv"',
          "Cache-Control": "no-store",
        },
      });
    }

    const xlsx = buildProductImportTemplateXlsx();
    return new NextResponse(new Uint8Array(xlsx), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="modelo-importacao-produtos-servicos.xlsx"',
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Não foi possível gerar o modelo.";
    const status = /permissão|não autenticado|acesso/i.test(message) ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
