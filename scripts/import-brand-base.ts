/**
 * Script CLI administrativo para importação / DRY-RUN / rollback da base de prospecção por marcas.
 *
 * Exemplos:
 *   DRY-RUN (padrão, não grava nada):
 *     npx tsx scripts/import-brand-base.ts --workspace <UUID> --dir ./dadosleads/json --users ./user-map.json
 *
 *   GRAVAÇÃO (exige --confirm):
 *     npx tsx scripts/import-brand-base.ts --workspace <UUID> --dir ./dadosleads/json --users ./user-map.json --confirm
 *
 *   DESFAZER LOTE:
 *     npx tsx scripts/import-brand-base.ts --workspace <UUID> --rollback <BATCH_UUID>
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  runBrandBaseImport,
  undoBrandBaseImport,
  type BrandBaseDataset,
  type UserMapping,
} from "../src/lib/crm/brand-base-import";

function getArg(flag: string): string | null {
  const idx = process.argv.indexOf(flag);
  if (idx === -1) return null;
  return process.argv[idx + 1] ?? null;
}

function readJson<T>(dir: string, name: string): T {
  const full = path.join(dir, name);
  return JSON.parse(fs.readFileSync(full, "utf8")) as T;
}

async function main() {
  const workspaceId = getArg("--workspace");
  const rollbackBatchId = getArg("--rollback");
  const dir = getArg("--dir");
  const usersFile = getArg("--users");
  const confirm = process.argv.includes("--confirm");

  if (!workspaceId) {
    console.error("Uso obrigatório: --workspace <WORKSPACE_UUID>");
    process.exit(1);
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    console.error("Defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no ambiente.");
    process.exit(1);
  }

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  if (rollbackBatchId) {
    console.log(`Desfazendo lote ${rollbackBatchId} no workspace ${workspaceId}...`);
    const res = await undoBrandBaseImport(db, workspaceId, rollbackBatchId);
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.ok ? 0 : 1);
  }

  if (!dir || !usersFile) {
    console.error("Informe --dir <PASTA_JSON> e --users <ARQUIVO_MAPEAMENTO_JSON>.");
    process.exit(1);
  }

  const dataset: BrandBaseDataset = {
    usuarios: readJson(dir, "usuarios.json"),
    etapas: readJson(dir, "etapas.json"),
    marcas: readJson(dir, "marcas.json"),
    marca_apelidos: readJson(dir, "marca_apelidos.json"),
    negocios: readJson(dir, "negocios.json"),
    notas: readJson(dir, "notas.json"),
    ocupacoes: readJson(dir, "ocupacoes.json"),
    ocupacao_unidades: readJson(dir, "ocupacao_unidades.json"),
    unidades: readJson(dir, "unidades.json"),
    fila_distribuicao: readJson(dir, "fila_distribuicao.json"),
  };
  const userMapping = JSON.parse(fs.readFileSync(usersFile, "utf8")) as UserMapping;

  const report = await runBrandBaseImport({
    db,
    workspaceId,
    dataset,
    userMapping,
    confirm,
    fileName: path.basename(dir),
  });

  console.log(JSON.stringify(report, null, 2));
  process.exit(report.ok ? 0 : 1);
}

main().catch((err) => {
  console.error("[import-brand-base] erro:", err);
  process.exit(1);
});
