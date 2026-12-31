#!/usr/bin/env node
// .agents/skills/homolog-audit-e2e/scripts/audit-collections-integrity.mjs
// Suporta --help antes de qualquer import dinâmico (execução como caixa-preta)
if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log(`
Uso: node audit-collections-integrity.mjs [--engine postgres|firestore|mongodb] [--map relations.json] [--sample 500]

Executa auditoria estritamente SOMENTE LEITURA de integridade referencial,
RLS/políticas (Postgres/Supabase) e documentos/registros órfãos em homologação.

Variáveis de ambiente por engine:
  postgres  (padrão): HOMOLOG_PG_URI (opcional: requer pacote 'pg')
  firestore          : GOOGLE_APPLICATION_CREDENTIALS (requer 'firebase-admin')
  mongodb            : HOMOLOG_MONGO_URI, HOMOLOG_MONGO_DB (requer 'mongodb')

Opções:
  --engine <nome>   postgres | firestore | mongodb (padrão: postgres)
  --map <arquivo>   JSON com softReferences / subcollections / crossCollection
  --sample <n>      Tamanho máximo da amostra (padrão: 500)
  --help, -h        Exibe esta ajuda e sai
`);
  process.exit(0);
}

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IDENT_RE = /^[a-z_][a-z0-9_]*$/;

function getArg(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

function assertIdent(value, label) {
  if (typeof value !== 'string' || !IDENT_RE.test(value)) {
    throw new Error(`Identificador SQL inválido em ${label}: "${value}"`);
  }
  return value;
}

const engine = getArg('--engine', 'postgres').toLowerCase();
const mapPath = getArg('--map', '');
const sampleSize = Math.max(1, Math.min(5000, Number(getArg('--sample', '500')) || 500));

function loadRelations(optional) {
  if (!mapPath) {
    if (optional) return { softReferences: [], subcollections: [], crossCollection: [] };
    throw new Error('Informe --map <arquivo.json> para esta engine.');
  }
  return JSON.parse(fs.readFileSync(mapPath, 'utf8'));
}

async function auditPostgres() {
  const uri = process.env.HOMOLOG_PG_URI;
  if (!uri) {
    console.error(
      'HOMOLOG_PG_URI não definida. Defina a connection string somente leitura de homologação ou execute scripts/sql/supabase-integrity-checks.sql via MCP Supabase.',
    );
    process.exit(2);
  }

  let pg;
  try {
    pg = await import('pg');
  } catch {
    console.error(
      'Pacote "pg" não instalado. Instale com `npm i -D pg` ou execute scripts/sql/supabase-integrity-checks.sql via MCP Supabase `execute_sql`.',
    );
    process.exit(2);
  }

  const relations = loadRelations(true);
  const Client = pg.Client || pg.default?.Client;
  const client = new Client({ connectionString: uri });
  const result = { checks: {}, softReferenceOrphans: [] };

  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET TRANSACTION READ ONLY');

    const sqlPath = path.join(__dirname, 'sql', 'supabase-integrity-checks.sql');
    const rawSql = fs.readFileSync(sqlPath, 'utf8');
    const statements = rawSql
      .split(';')
      .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
      .filter(Boolean);

    const checkNames = [
      'tablesWithoutRls',
      'permissivePolicies',
      'securityDefinerWithoutSearchPath',
      'uuidIdColumnsWithoutFk',
      'foreignKeysWithoutIndex',
    ];

    for (let i = 0; i < statements.length; i += 1) {
      const name = checkNames[i] || `check_${i + 1}`;
      const res = await client.query(statements[i]);
      result.checks[name] = res.rows;
    }

    for (const rel of relations.softReferences || []) {
      const child = assertIdent(rel.child, 'child');
      const fk = assertIdent(rel.foreignKey, 'foreignKey');
      const parent = assertIdent(rel.parent, 'parent');
      const pk = assertIdent(rel.parentKey || 'id', 'parentKey');

      const orphanSql = `
        SELECT c.id AS child_id, c.${fk} AS missing_ref
        FROM (SELECT id, ${fk} FROM public.${child} WHERE ${fk} IS NOT NULL LIMIT $1) c
        LEFT JOIN public.${parent} p ON p.${pk} = c.${fk}
        WHERE p.${pk} IS NULL
        LIMIT 50
      `;
      const res = await client.query(orphanSql, [sampleSize]);
      result.softReferenceOrphans.push({
        relation: `${child}.${fk} -> ${parent}.${pk}`,
        sampled: sampleSize,
        orphansDetected: res.rows.length,
        sampleRows: res.rows.slice(0, 5),
        status: res.rows.length === 0 ? 'OK' : 'BROKEN_REFERENCES',
      });
    }
  } finally {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignora erro de rollback se conexão já caiu
    }
    await client.end();
  }

  return result;
}

async function auditMongo(uri, dbName) {
  if (!uri || !dbName) {
    throw new Error('Defina HOMOLOG_MONGO_URI e HOMOLOG_MONGO_DB.');
  }
  const relations = loadRelations(false);
  const { MongoClient } = await import('mongodb');
  const client = new MongoClient(uri, { readPreference: 'secondaryPreferred' });
  await client.connect();
  const db = client.db(dbName);
  const findings = [];

  try {
    for (const rel of relations.crossCollection || []) {
      const orphans = await db
        .collection(rel.child)
        .aggregate([
          { $limit: sampleSize },
          {
            $lookup: {
              from: rel.parent,
              localField: rel.foreignKey,
              foreignField: rel.parentKey || '_id',
              as: '_parentRef',
            },
          },
          { $match: { _parentRef: { $eq: [] } } },
          { $project: { _id: 1, [rel.foreignKey]: 1 } },
          { $limit: 50 },
        ])
        .toArray();

      findings.push({
        relation: `${rel.child}.${rel.foreignKey} -> ${rel.parent}.${rel.parentKey || '_id'}`,
        sampled: sampleSize,
        orphansDetected: orphans.length,
        sampleIds: orphans.slice(0, 5).map((d) => String(d._id)),
        status: orphans.length === 0 ? 'OK' : 'BROKEN_REFERENCES',
      });
    }
  } finally {
    await client.close();
  }
  return findings;
}

async function auditFirestore() {
  const relations = loadRelations(false);
  const { initializeApp, applicationDefault } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  initializeApp({ credential: applicationDefault() });
  const db = getFirestore();
  const findings = [];

  for (const subName of relations.subcollections || []) {
    const snap = await db.collectionGroup(subName).limit(sampleSize).get();
    const orphanPaths = [];
    const checkedParents = new Map();

    for (const doc of snap.docs) {
      const parentRef = doc.ref.parent.parent;
      if (!parentRef) continue;
      if (!checkedParents.has(parentRef.path)) {
        const parentSnap = await parentRef.get();
        checkedParents.set(parentRef.path, parentSnap.exists);
      }
      if (!checkedParents.get(parentRef.path)) {
        orphanPaths.push(doc.ref.path);
      }
    }

    findings.push({
      check: `subcollection_orphan:${subName}`,
      sampled: snap.size,
      orphansDetected: orphanPaths.length,
      samplePaths: orphanPaths.slice(0, 5),
      status: orphanPaths.length === 0 ? 'OK' : 'ORPHAN_SUBCOLLECTION_DOCS',
    });
  }

  for (const rel of relations.crossCollection || []) {
    const snap = await db.collection(rel.child).limit(sampleSize).get();
    const missing = [];
    const seenParents = new Map();

    for (const doc of snap.docs) {
      const fk = doc.get(rel.foreignKey);
      if (!fk) {
        if (rel.required) missing.push({ docId: doc.id, reason: 'NULL_FK' });
        continue;
      }
      const key = `${rel.parent}/${fk}`;
      if (!seenParents.has(key)) {
        const pSnap = await db.doc(key).get();
        seenParents.set(key, pSnap.exists);
      }
      if (!seenParents.get(key)) {
        missing.push({ docId: doc.id, missingRef: key });
      }
    }

    findings.push({
      relation: `${rel.child}.${rel.foreignKey} -> ${rel.parent}`,
      sampled: snap.size,
      orphansDetected: missing.length,
      sampleIds: missing.slice(0, 5),
      status: missing.length === 0 ? 'OK' : 'BROKEN_REFERENCES',
    });
  }

  return findings;
}

let report;
if (engine === 'postgres' || engine === 'supabase') {
  report = await auditPostgres();
} else if (engine === 'mongodb') {
  report = await auditMongo(process.env.HOMOLOG_MONGO_URI, process.env.HOMOLOG_MONGO_DB);
} else if (engine === 'firestore') {
  report = await auditFirestore();
} else {
  console.error(`Engine não suportada: "${engine}". Use postgres, firestore ou mongodb.`);
  process.exit(1);
}

console.log(JSON.stringify({ engine, timestamp: new Date().toISOString(), report }, null, 2));
