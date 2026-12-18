import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import { resolveEnterpriseForCmsSite } from "@/lib/wayfinding/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ImportFloorInput {
  replace_floor_id?: string | null;
  name: string;
  level_order: number;
  svg_url: string;
  width_px?: number;
  height_px?: number;
  meters_per_px?: number;
  source_file_url?: string | null;
  source_file_type?: "svg" | "pdf" | "image" | null;
  source_page_number?: number | null;
  keep_plan_data?: boolean;
}

function isMissingColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "42703" ||
    err.code === "PGRST204" ||
    /column .* does not exist|could not find the .* column/i.test(err.message ?? "")
  );
}

export async function POST(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: { site?: string; floors?: ImportFloorInput[] };
  try {
    body = (await req.json()) as { site?: string; floors?: ImportFloorInput[] };
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const resolved = await resolveEnterpriseForCmsSite(String(body.site ?? ""), auth);
  if (resolved.error) return resolved.error;

  const items = Array.isArray(body.floors) ? body.floors : [];
  if (items.length === 0) {
    return NextResponse.json({ error: "Envie ao menos um piso para importar." }, { status: 400 });
  }
  if (items.length > 30) {
    return NextResponse.json({ error: "Máximo de 30 pisos por importação." }, { status: 400 });
  }

  const db = admin();
  const saved: Array<Record<string, unknown>> = [];
  let replacedCount = 0;
  let createdCount = 0;

  for (const item of items) {
    const name = String(item.name ?? "").trim();
    const svgUrl = String(item.svg_url ?? "").trim();
    if (!name || !svgUrl) {
      return NextResponse.json(
        { error: "Todos os pisos importados precisam de nome e imagem/SVG da planta." },
        { status: 400 },
      );
    }

    const levelOrder = Number.isFinite(Number(item.level_order)) ? Number(item.level_order) : 1;
    const widthPx = Math.max(100, Math.round(Number(item.width_px ?? 1200) || 1200));
    const heightPx = Math.max(100, Math.round(Number(item.height_px ?? 800) || 800));
    const metersPerPx = Math.max(0.001, Number(item.meters_per_px ?? 0.08) || 0.08);
    const replaceId = item.replace_floor_id ? String(item.replace_floor_id).trim() : "";

    if (replaceId) {
      const basePatch: Record<string, unknown> = {
        name,
        level_order: levelOrder,
        svg_url: svgUrl,
        width_px: widthPx,
        height_px: heightPx,
        meters_per_px: metersPerPx,
        is_active: true,
      };
      const extendedPatch: Record<string, unknown> = {
        ...basePatch,
        source_file_url: item.source_file_url ?? svgUrl,
        source_file_type: item.source_file_type ?? "svg",
        source_page_number: item.source_page_number ?? null,
      };
      // Quando substitui a planta por um novo SVG/PDF, limpa plan_data antigo para que a nova planta apareça imediatamente no 3D
      if (!item.keep_plan_data) {
        extendedPatch.plan_data = null;
      }

      let { data, error: updErr } = await db
        .from("crmv2_map_floors")
        .update(extendedPatch)
        .eq("id", replaceId)
        .eq("enterprise_id", resolved.data.enterpriseId)
        .select("*")
        .single();

      if (updErr && isMissingColumnError(updErr)) {
        ({ data, error: updErr } = await db
          .from("crmv2_map_floors")
          .update(basePatch)
          .eq("id", replaceId)
          .eq("enterprise_id", resolved.data.enterpriseId)
          .select("*")
          .single());
      }

      if (updErr) {
        return NextResponse.json(
          { error: `Erro ao substituir piso "${name}": ${updErr.message}` },
          { status: 500 },
        );
      }
      if (data) saved.push(data as Record<string, unknown>);
      replacedCount += 1;
    } else {
      const baseInsert: Record<string, unknown> = {
        enterprise_id: resolved.data.enterpriseId,
        name,
        level_order: levelOrder,
        svg_url: svgUrl,
        width_px: widthPx,
        height_px: heightPx,
        meters_per_px: metersPerPx,
        is_active: true,
      };
      const extendedInsert: Record<string, unknown> = {
        ...baseInsert,
        source_file_url: item.source_file_url ?? svgUrl,
        source_file_type: item.source_file_type ?? "svg",
        source_page_number: item.source_page_number ?? null,
      };

      let { data, error: insErr } = await db
        .from("crmv2_map_floors")
        .insert(extendedInsert)
        .select("*")
        .single();

      if (insErr && isMissingColumnError(insErr)) {
        ({ data, error: insErr } = await db
          .from("crmv2_map_floors")
          .insert(baseInsert)
          .select("*")
          .single());
      }

      if (insErr) {
        return NextResponse.json(
          { error: `Erro ao criar piso "${name}": ${insErr.message}` },
          { status: 500 },
        );
      }
      if (data) saved.push(data as Record<string, unknown>);
      createdCount += 1;
    }
  }

  return NextResponse.json({
    ok: true,
    replacedCount,
    createdCount,
    floors: saved,
  });
}
