# Fases 4 e 5 — Rubrica de Banco, Segurança, Performance e FinOps

Engine primária deste repositório: **Supabase (Postgres)**. As seções de
Firestore e MongoDB são mantidas como referência para projetos portáveis.

## 1. Supabase / Postgres — Integridade e Segurança

Execute [supabase-integrity-checks.sql](../scripts/sql/supabase-integrity-checks.sql)
via MCP Supabase `execute_sql` (somente `SELECT`) ou rode
`audit-collections-integrity.mjs --engine postgres`.

| Verificação | Sintoma / Risco | Critério e Remediação |
| --- | --- | --- |
| Tabelas `public` sem RLS | `relrowsecurity = false` expõe dados via PostgREST/anon key | **P0.** Habilitar `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` e criar políticas deny-by-default |
| Policies permissivas | `USING (true)` ou `WITH CHECK (true)` sem papel restrito | **P0/P1.** Restringir por `auth.uid()` e vínculo com `workspace_id` |
| Isolamento BOLA | Autenticação checada sem ownership/tenant | Executar sonda dual-user (`User A` vs `User B`) usando `anon key` + JWT; exigir bloqueio de leitura/escrita cruzada |
| `SECURITY DEFINER` sem `search_path` | Hijack de `search_path` permitindo escalação | **P1.** Definir `SET search_path = public, pg_temp` (ou vazio com nomes qualificados) |
| Exposição de `service_role` | `SUPABASE_SERVICE_ROLE_KEY` em código cliente ou `NEXT_PUBLIC_*` | **P0.** Restringir ao servidor e validar sessão/ownership antes de consultar |
| Colunas `*_id` sem FK | Referências soft acumulam órfãos silenciosamente | Auditar órfãos via `LEFT JOIN ... WHERE p.id IS NULL`; adicionar FK ou rotina de reconciliação |
| FKs sem índice | Joins/deletes em cascata fazem `Seq Scan` | Criar índice B-tree na coluna FK das tabelas com crescimento |
| Advisors Supabase | Alertas de segurança e performance (`get_advisors`) | Rodar `get_advisors` (`security` e `performance`) quando MCP estiver disponível |
| Plano de execução | `Seq Scan` em tabela grande, `Sort` em disco | Usar `EXPLAIN` (sem `ANALYZE`) por padrão; `EXPLAIN (ANALYZE)` apenas em `SELECT` dentro de `BEGIN; SET TRANSACTION READ ONLY; ... ROLLBACK;` e consultar `pg_stat_statements` |

## 2. Referência Opcional — Firestore e MongoDB

- **Firestore:**
  - Órfãos em subcoleções via `collectionGroup` checando `ref.parent.parent.get().exists`.
  - Referências cruzadas entre coleções e consistência de triggers/exclusão recursiva.
  - Limites físicos: 1 MiB/doc (Standard) ou 16 MiB (Enterprise), 40.000 entradas
    de índice/doc, 8 MiB de soma de índices, ~1 escrita/s por doc e hotspots por
    ID sequencial.
  - Security Rules: proibir `if true`, modo de teste expirável, checar `get` vs
    `list`, `hasOnly` em escritas, App Check e excesso de `get()`/`exists()`
    (limite 10 em single-doc/queries, 20 em batches; cobram leituras extras).
  - Query Explain: `explain({ analyze: false })` (1 leitura) ou `analyze: true`
    observando `indexesUsed` e `readOperations` vs `resultsReturned`.
- **MongoDB:**
  - Órfãos: `$lookup` + `$match: { _parentRef: { $eq: [] } }` com `$limit`.
  - Consistência forte: transações multi-doc (`snapshot`/`majority`, retry só em
    `TransientTransactionError`, limite 60 s).
  - Consistência eventual: Change Streams idempotentes + quarentena com TTL.
  - Schema drift: `$jsonSchema` com `validationAction: "error"` e
    `validationLevel: "strict"`.
  - Explain: `explain("executionStats")` sinalizando `COLLSCAN`, `SORT` (> 100 MB)
    e razão `nReturned / totalKeysExamined < 0.1`.

## 3. Quality Gates de Performance

### Frontend (Core Web Vitals)
- **LCP** ≤ 2,5 s
- **INP** ≤ 200 ms (monitorar tarefas longas > 50 ms no Playwright; em
  laboratório usar TBT como proxy)
- **CLS** ≤ 0,1
- **TTFB** ≤ 800 ms (diagnóstico auxiliar de servidor/rede)

Avaliar separadamente em desktop (`1440x900`) e mobile (`390x844`). Recursos
avançados de trace/heap snapshot exigem Chrome local via Chrome DevTools MCP ou
Playwright.

### Backend / APIs (Grafana k6)
- Pontos de partida (calibrar contra SLOs reais): `p(95) < 500 ms`,
  `p(99) < 1500 ms` (`< 2000 ms` para páginas HTML), taxa de falha `< 1%`,
  checks `> 99%`.
- Nunca aprovar API apenas pela média aritmética.

## 4. Auditoria FinOps (Custo em Escala)

### Supabase / Postgres / Next.js / IA
1. **Listagens sem `.range()` ou `.limit()`:** queries que puxam tabelas
   inteiras a cada abertura de tela multiplicam egress, memória e latência.
2. **Assinaturas Realtime sem cleanup:** `.channel(...)` sem
   `supabase.removeChannel(channel)` no retorno do `useEffect`, ou dependência
   de hook causando loop de reconexão.
3. **Polling do worker e frequência de cron:** revisar `WORKER_IDLE_MS` e
   agendamentos em `0002_cron.sql` buscando queries pesadas em loop curto.
4. **Custo de tokens IA:** revisar registros e guardrails em `ai_token_usage`,
   ausência de teto por workspace/conversa, contexto reenviado sem truncar e
   retries descontrolados.
5. **Egress e Storage:** download de blobs/mídias sem paginação, cache-control
   ausente ou bucket público expondo arquivos grandes.
6. **Triggers recursivos:** triggers `AFTER UPDATE` que atualizam a própria
   tabela sem guarda `IS DISTINCT FROM` ou `WHEN`.

### Anti-padrões NoSQL / Serverless (quando aplicável)
- Firestore sem `.limit()` / `startAfter()`, listeners `onSnapshot` sem
  `unsubscribe` ou dobrando `limit()`, Cloud Functions `onWrite`/`onUpdate` sem
  guarda `before` vs `after` / idempotência / `maxInstances`, `minInstances > 0`
  ocioso, `get()`/`exists()` em excesso nas rules, Data Access Audit Logs
  ligados após diagnóstico e escrita em índices na edição Enterprise (onde cada
  índice consome write units adicionais).
