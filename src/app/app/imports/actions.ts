"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit, notify } from "@/lib/crm/audit";
import { ensureCrmDefaults } from "@/lib/crm/defaults";
import {
  dedupeKey,
  mapRows,
  normalizeCnpj,
  normalizeEmail,
  normalizePhone,
  parseMoney,
  parseTabular,
  toCsv,
  type ImportObject,
} from "@/lib/crm/import";

export interface ExecuteImportInput {
  object: ImportObject;
  fileName: string;
  text: string;
  mapping: Record<number, string>;
  dedupeStrategy: "skip" | "update" | "create";
}

export async function executeImport(input: ExecuteImportInput): Promise<
  ActionResult<{
    importId: string;
    total: number;
    created: number;
    updated: number;
    skipped: number;
    errors: { row: number; message: string }[];
  }>
> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "imports", "C");
    const parsed = parseTabular(input.text, input.fileName);
    if ("error" in parsed) return { ok: false, error: parsed.error };
    if (parsed.rows.length > 2000) return { ok: false, error: "Limite de 2.000 linhas por arquivo neste importador." };

    const mapped = mapRows(parsed, input.mapping, input.object);
    const db = admin();

    // Índice de registros existentes para deduplicação
    const existingByKey = new Map<string, string>();
    let defaultPipelineId: string | null = null;
    let firstStageId: string | null = null;
    const stageByName = new Map<string, string>();
    const contactByEmail = new Map<string, string>();

    if (input.object === "contacts") {
      const { data } = await db
        .from("contacts")
        .select("id, email, phone_number")
        .eq("workspace_id", ctx.workspaceId)
        .is("deleted_at", null)
        .limit(5000);
      for (const c of data ?? []) {
        const em = normalizeEmail(c.email as string);
        const ph = normalizePhone(c.phone_number as string);
        if (em) existingByKey.set(em, c.id as string);
        if (ph) existingByKey.set(ph, c.id as string);
      }
    } else if (input.object === "companies") {
      const { data } = await db
        .from("companies")
        .select("id, cnpj, name")
        .eq("workspace_id", ctx.workspaceId)
        .is("deleted_at", null)
        .limit(5000);
      for (const c of data ?? []) {
        const k = dedupeKey("companies", { cnpj: (c.cnpj as string) ?? "", name: (c.name as string) ?? "" });
        if (k) existingByKey.set(k, c.id as string);
      }
    } else if (input.object === "products") {
      const { data } = await db.from("products").select("id, sku, name").eq("workspace_id", ctx.workspaceId).limit(5000);
      for (const p of data ?? []) {
        const k = dedupeKey("products", { sku: (p.sku as string) ?? "", name: (p.name as string) ?? "" });
        if (k) existingByKey.set(k, p.id as string);
      }
    } else if (input.object === "deals") {
      await ensureCrmDefaults(ctx.workspaceId);
      const [{ data: pipe }, { data: deals }, { data: contacts }] = await Promise.all([
        db.from("pipelines").select("id").eq("workspace_id", ctx.workspaceId).eq("archived", false).order("is_default", { ascending: false }).limit(1).maybeSingle(),
        db.from("deals").select("id, title").eq("workspace_id", ctx.workspaceId).is("deleted_at", null).limit(5000),
        db.from("contacts").select("id, email").eq("workspace_id", ctx.workspaceId).is("deleted_at", null).not("email", "is", null).limit(5000),
      ]);
      defaultPipelineId = (pipe?.id as string) ?? null;
      if (defaultPipelineId) {
        const { data: st } = await db
          .from("pipeline_stages")
          .select("id, name")
          .eq("pipeline_id", defaultPipelineId)
          .order("position", { ascending: true });
        firstStageId = (st?.[0]?.id as string) ?? null;
        for (const s of st ?? []) stageByName.set(String(s.name).trim().toLowerCase(), s.id as string);
      }
      for (const d of deals ?? []) {
        const k = dedupeKey("deals", { title: (d.title as string) ?? "" });
        if (k) existingByKey.set(k, d.id as string);
      }
      for (const c of contacts ?? []) {
        const em = normalizeEmail(c.email as string);
        if (em) contactByEmail.set(em, c.id as string);
      }
    }

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors: { row: number; message: string }[] = [];
    const createdIds: string[] = [];

    for (const row of mapped) {
      if (row.errors.length > 0) {
        errors.push({ row: row.index + 2, message: row.errors.join("; ") });
        continue;
      }
      const key = dedupeKey(input.object, row.data);
      const existingId = key ? existingByKey.get(key) : undefined;

      if (existingId && input.dedupeStrategy === "skip") {
        skipped++;
        continue;
      }

      try {
        if (input.object === "contacts") {
          const payload = {
            name: row.data.name.trim(),
            email: normalizeEmail(row.data.email),
            phone_number: normalizePhone(row.data.phone_number),
            company: row.data.company?.trim() || null,
            job_title: row.data.job_title?.trim() || null,
            document: row.data.document?.trim() || null,
            lead_source: row.data.lead_source?.trim() || "import",
            interest: row.data.interest?.trim() || null,
            tags: row.data.tags
              ? row.data.tags
                  .split(/[;,]/)
                  .map((t) => t.trim())
                  .filter(Boolean)
              : [],
            notes: row.data.notes?.trim() || null,
          };
          if (existingId && input.dedupeStrategy === "update") {
            await db.from("contacts").update(payload).eq("id", existingId).eq("workspace_id", ctx.workspaceId);
            updated++;
          } else {
            const insertRow = {
              ...payload,
              workspace_id: ctx.workspaceId,
              channel: "manual",
              origin: "import",
              owner_user_id: ctx.userId,
            };
            let { data: ins, error } = await db
              .from("contacts")
              .insert(insertRow)
              .select("id")
              .single();
            if (error && /origin/i.test(error.message ?? "") && /column|schema cache|does not exist/i.test(error.message ?? "")) {
              const { origin: _omit, ...legacyRow } = insertRow;
              void _omit;
              ({ data: ins, error } = await db
                .from("contacts")
                .insert(legacyRow)
                .select("id")
                .single());
            }
            if (error) throw error;
            if (ins) {
              createdIds.push(ins.id as string);
              if (key) existingByKey.set(key, ins.id as string);
            }
            created++;
          }
        } else if (input.object === "companies") {
          const payload = {
            name: row.data.name.trim(),
            trade_name: row.data.trade_name?.trim() || null,
            cnpj: normalizeCnpj(row.data.cnpj),
            segment: row.data.segment?.trim() || null,
            size: row.data.size?.trim() || null,
            website: row.data.website?.trim() || null,
            phone: normalizePhone(row.data.phone),
            email: normalizeEmail(row.data.email),
          };
          if (existingId && input.dedupeStrategy === "update") {
            await db.from("companies").update(payload).eq("id", existingId).eq("workspace_id", ctx.workspaceId);
            updated++;
          } else {
            const { data: ins, error } = await db
              .from("companies")
              .insert({ ...payload, workspace_id: ctx.workspaceId, owner_user_id: ctx.userId })
              .select("id")
              .single();
            if (error) throw error;
            if (ins) {
              createdIds.push(ins.id as string);
              if (key) existingByKey.set(key, ins.id as string);
            }
            created++;
          }
        } else if (input.object === "products") {
          const kind = row.data.kind?.toLowerCase().includes("serv") ? "service" : "product";
          const payload = {
            name: row.data.name.trim(),
            sku: row.data.sku?.trim() || null,
            kind,
            category: row.data.category?.trim() || null,
            price: parseMoney(row.data.price),
            recurrence: row.data.recurrence?.trim() || "one_time",
            description: row.data.description?.trim() || null,
          };
          if (existingId && input.dedupeStrategy === "update") {
            await db.from("products").update(payload).eq("id", existingId).eq("workspace_id", ctx.workspaceId);
            updated++;
          } else {
            const { data: ins, error } = await db
              .from("products")
              .insert({ ...payload, workspace_id: ctx.workspaceId })
              .select("id")
              .single();
            if (error) throw error;
            if (ins) {
              createdIds.push(ins.id as string);
              if (key) existingByKey.set(key, ins.id as string);
            }
            created++;
          }
        } else if (input.object === "deals") {
          if (!defaultPipelineId || !firstStageId) throw new Error("Nenhum funil configurado para importar negócios.");
          const stageId = (row.data.stage && stageByName.get(row.data.stage.trim().toLowerCase())) || firstStageId;
          const contactId = row.data.contact_email ? contactByEmail.get(normalizeEmail(row.data.contact_email) ?? "") ?? null : null;
          const payload = {
            title: row.data.title.trim(),
            value: parseMoney(row.data.value),
            pipeline_id: defaultPipelineId,
            stage_id: stageId,
            contact_id: contactId,
            expected_close_date: row.data.expected_close_date?.trim() || null,
            source: row.data.source?.trim() || "import",
          };
          if (existingId && input.dedupeStrategy === "update") {
            await db.from("deals").update(payload).eq("id", existingId).eq("workspace_id", ctx.workspaceId);
            updated++;
          } else {
            const { data: ins, error } = await db
              .from("deals")
              .insert({ ...payload, workspace_id: ctx.workspaceId, owner_user_id: ctx.userId })
              .select("id")
              .single();
            if (error) throw error;
            if (ins) {
              createdIds.push(ins.id as string);
              if (key) existingByKey.set(key, ins.id as string);
            }
            created++;
          }
        }
      } catch (e) {
        errors.push({ row: row.index + 2, message: e instanceof Error ? e.message : "Erro ao persistir linha" });
      }
    }

    const { data: imp, error: impErr } = await db
      .from("data_imports")
      .insert({
        workspace_id: ctx.workspaceId,
        object: input.object,
        file_name: input.fileName || "manual.csv",
        status: errors.length > 0 && created === 0 && updated === 0 ? "failed" : "done",
        dedupe_strategy: input.dedupeStrategy,
        total_rows: mapped.length,
        created_rows: created,
        updated_rows: updated,
        skipped_rows: skipped,
        error_rows: errors.length,
        errors: errors.slice(0, 100),
        created_ids: createdIds,
        created_by: ctx.userId,
        finished_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (impErr) throw impErr;

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "import",
      entity: input.object,
      entityId: imp.id as string,
      summary: `Importação de ${input.object}: ${created} criados, ${updated} atualizados, ${skipped} ignorados, ${errors.length} erros`,
    });
    await notify(ctx.workspaceId, {
      type: "import_done",
      title: `Importação concluída (${input.object})`,
      body: `${created} criados · ${updated} atualizados · ${errors.length} erros`,
      link: "/app/imports",
    });

    revalidatePath("/app/imports");
    revalidatePath("/app/contacts");
    revalidatePath("/app/crm");
    revalidatePath("/app/deals");

    return {
      ok: true,
      data: {
        importId: imp.id as string,
        total: mapped.length,
        created,
        updated,
        skipped,
        errors: errors.slice(0, 50),
      },
    };
  } catch (err) {
    return fail(err);
  }
}

export async function rollbackImport(importId: string): Promise<ActionResult<{ reverted: number }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "imports", "D");
    const db = admin();
    const { data: imp } = await db
      .from("data_imports")
      .select("id, object, status, created_ids")
      .eq("id", importId)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();
    if (!imp) return { ok: false, error: "Importação não encontrada." };
    if (imp.status === "rolled_back") return { ok: false, error: "Esta importação já foi revertida." };

    const ids = (imp.created_ids as string[]) ?? [];
    if (ids.length > 0) {
      const now = new Date().toISOString();
      for (let i = 0; i < ids.length; i += 200) {
        const chunk = ids.slice(i, i + 200);
        if (imp.object === "contacts" || imp.object === "companies" || imp.object === "deals") {
          await db.from(imp.object).update({ deleted_at: now }).eq("workspace_id", ctx.workspaceId).in("id", chunk);
        } else if (imp.object === "products") {
          await db.from("products").delete().eq("workspace_id", ctx.workspaceId).in("id", chunk);
        }
      }
    }

    await db.from("data_imports").update({ status: "rolled_back" }).eq("id", importId);
    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "rollback",
      entity: "data_import",
      entityId: importId,
      summary: `Rollback de importação (${imp.object}): ${ids.length} registros removidos`,
      severity: "warning",
    });

    revalidatePath("/app/imports");
    revalidatePath("/app/contacts");
    revalidatePath("/app/crm");
    revalidatePath("/app/deals");
    return { ok: true, data: { reverted: ids.length } };
  } catch (err) {
    return fail(err);
  }
}

export async function exportObjectsCsv(object: ImportObject): Promise<ActionResult<{ fileName: string; csv: string; count: number }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "imports", "R");
    const db = admin();

    if (object === "contacts") {
      const { data } = await db
        .from("contacts")
        .select("name, email, phone_number, company, job_title, channel, lead_source, interest, score, tags")
        .eq("workspace_id", ctx.workspaceId)
        .is("deleted_at", null)
        .limit(5000);
      const rows = (data ?? []).map((c) => [
        c.name,
        c.email,
        c.phone_number,
        c.company,
        c.job_title,
        c.channel,
        c.lead_source,
        c.interest,
        c.score,
        Array.isArray(c.tags) ? c.tags.join(";") : "",
      ]);
      const csv = toCsv(["Nome", "E-mail", "Telefone", "Empresa", "Cargo", "Canal", "Origem", "Interesse", "Score", "Tags"], rows);
      await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "export", entity: "contacts", summary: `Exportação CSV de ${rows.length} contatos` });
      return { ok: true, data: { fileName: `contatos-${new Date().toISOString().slice(0, 10)}.csv`, csv, count: rows.length } };
    }

    if (object === "companies") {
      const { data } = await db
        .from("companies")
        .select("name, trade_name, cnpj, segment, size, website, phone, email")
        .eq("workspace_id", ctx.workspaceId)
        .is("deleted_at", null)
        .limit(5000);
      const rows = (data ?? []).map((c) => [c.name, c.trade_name, c.cnpj, c.segment, c.size, c.website, c.phone, c.email]);
      const csv = toCsv(["RazaoSocial", "NomeFantasia", "CNPJ", "Segmento", "Porte", "Site", "Telefone", "Email"], rows);
      await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "export", entity: "companies", summary: `Exportação CSV de ${rows.length} empresas` });
      return { ok: true, data: { fileName: `empresas-${new Date().toISOString().slice(0, 10)}.csv`, csv, count: rows.length } };
    }

    if (object === "products") {
      const { data } = await db.from("products").select("name, sku, kind, category, price, recurrence, status").eq("workspace_id", ctx.workspaceId).limit(5000);
      const rows = (data ?? []).map((p) => [p.name, p.sku, p.kind, p.category, p.price, p.recurrence, p.status]);
      const csv = toCsv(["Nome", "SKU", "Tipo", "Categoria", "Preco", "Recorrencia", "Status"], rows);
      return { ok: true, data: { fileName: `produtos-${new Date().toISOString().slice(0, 10)}.csv`, csv, count: rows.length } };
    }

    const { data } = await db
      .from("deals")
      .select("title, value, status, source, expected_close_date")
      .eq("workspace_id", ctx.workspaceId)
      .is("deleted_at", null)
      .limit(5000);
    const rows = (data ?? []).map((d) => [d.title, d.value, d.status, d.source, d.expected_close_date]);
    const csv = toCsv(["Titulo", "Valor", "Status", "Origem", "PrevisaoFechamento"], rows);
    return { ok: true, data: { fileName: `negocios-${new Date().toISOString().slice(0, 10)}.csv`, csv, count: rows.length } };
  } catch (err) {
    return fail(err);
  }
}
