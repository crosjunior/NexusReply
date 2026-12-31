---
name: homolog-audit-e2e
description: >-
  Executa auditoria E2E completa em aplicações web online em ambiente de
  homologação: engenharia reversa de regras de negócio e arquitetura, fluxos
  funcionais E2E, injeção de falhas validando UX amigável ao usuário e e-mail
  diagnóstico sanitizado (LGPD) ao suporte, integridade referencial e RLS de
  tabelas Supabase/Postgres (com suporte opcional a coleções Firestore/MongoDB),
  layout responsivo, acessibilidade WCAG 2.1 AA, performance (Core Web Vitals e
  k6) e auditoria FinOps. Use ao validar uma release em homologação, auditar
  fluxos de atendimento ou gerar relatório ISO/IEC 25010:2023 com soluções. Não
  use para refatorações pontuais, execução contra produção ou testes unitários
  isolados.
metadata:
  owner: qa-architecture
  standard: ISO-IEC-25010-2023
  version: "1.0.0"
---

# Auditoria Completa E2E em Homologação

Valida funcionalidades, fluxos de atendimento, tratamento personalizado de erro
(UX amigável + e-mail sanitizado ao suporte), integridade e segurança de banco,
layout/acessibilidade, performance e custos FinOps **exclusivamente em
homologação**.

## Fase 0 — Pré-voo Obrigatório (Bloqueio Imediato)

1. Leia [homolog-audit.config.json](../../homolog-audit.config.json). Confirme
   que `homologHosts` lista o host de `TARGET_BASE_URL` e que `forbiddenTargets`
   inclui os identificadores de produção. Se `homologHosts` estiver vazio ou
   `TARGET_BASE_URL` não pertencer à lista (exceto `localhost`/`127.0.0.1`),
   pare e peça confirmação ao usuário antes de prosseguir.
2. Gere `RUN_ID` no formato `yyyyMMdd-HHmm` (UTC ou local consistente).
3. Todo dado sintético criado deve usar o prefixo `qa_e2e_<RUN_ID>_` e ser
   removido ou revertido no teardown.
4. **Conformidade LGPD (Lei nº 13.709/2018):** nunca grave senhas, tokens JWT,
   chaves privadas, CPFs reais ou dados sensíveis no relatório final nem em
   evidências. Qualquer campo sensível sem mascaramento no e-mail ao suporte é
   **Falha Crítica (P0)**.
5. **Scripts como caixa-preta:** antes de ler o código-fonte de um script em
   `scripts/`, execute-o com `--help`.
6. **Somente leitura no banco:** no Supabase/Postgres use apenas `SELECT` (ou
   `BEGIN; SET TRANSACTION READ ONLY; ... ROLLBACK;`). Nunca execute DDL/DML
   nem `apply_migration` durante a auditoria.

## Árvore de Decisão de Execução

- **Sem `TARGET_BASE_URL`:** execute apenas a Fase 1 e solicite URL de
  homologação, credenciais de teste (`User A`, `User B`, `Admin`) e
  `EMAIL_SINK_API_URL` (caixa de teste de e-mail).
- **Mais de 5 módulos ou mais de 15 rotas:** use `run_workflow` com
  `ScriptPath` apontando para o caminho absoluto de
  [run_full_audit.py](./scripts/run_full_audit.py) e `Args`
  `{"target_url": "...", "email_api_url": "...", "repo_root": "...", "run_id": "..."}`
  para paralelizar em contextos isolados.
- **Aplicação enxuta (≤ 5 módulos):** execute as Fases 1–6 sequencialmente,
  delegando interações visuais ao subagente `browser`.

## Protocolo em 6 Fases

### Fase 1 — Engenharia Reversa, Arquitetura e Regras de Negócio
Leia [business-discovery.md](./references/business-discovery.md) e delegue ao
subagente `qa-business-analyst`. Mapeie rotas (`src/app/**`), APIs
(`route.ts`), migrações/RLS (`supabase/migrations/*.sql`), serviços, worker,
cron e testes. Extraia atores a partir do código de auth (nunca por suposição),
monte o inventário Given/When/Then, audite riscos estáticos e gere o
`fault-targets.json` real para a Fase 3.

### Fase 2 — Fluxos E2E, Layout, Responsividade e Acessibilidade
Use `browser` e/ou o subagente `e2e-fault-auditor` com
[audit-a11y-layout.spec.ts](./scripts/audit-a11y-layout.spec.ts). Percorra 100%
das funcionalidades mapeadas (caminho feliz, alternativos, vazios, textos
longos, duplo clique, expiração de sessão e reconexão). Valide viewports
`1440x900`, `768x1024` e `390x844`, erros de console/rede e WCAG 2.1 AA via
`@axe-core/playwright` (zero violações `critical` ou `serious`).

### Fase 3 — Injeção de Falhas e E-mail Sanitizado ao Suporte
Leia [error-contract-lgpd.md](./references/error-contract-lgpd.md) e execute
[audit-error-handling.spec.ts](./scripts/audit-error-handling.spec.ts). Para
cada alvo em `fault-targets.json`, injete HTTP 500, timeout e modo offline
registrando `page.route` antes da ação. Confirme dois sinais independentes:
(1) UI amigável com `correlationId` (`ERR-...`) sem stack trace (CWE-209) e
(2) chegada do e-mail ao suporte (quando `EMAIL_SINK_API_URL` estiver definido)
com os 8 itens obrigatórios e mascaramento LGPD. Avalie também proteção contra
alert storm e fallback de envio de e-mail no código.

### Fase 4 — Integridade Referencial, Segurança e Schema
Leia [db-finops-rubric.md](./references/db-finops-rubric.md) e delegue ao
subagente `db-integrity-finops`. No Supabase/Postgres (engine padrão), execute
[supabase-integrity-checks.sql](./scripts/sql/supabase-integrity-checks.sql)
via MCP Supabase `execute_sql` (somente `SELECT`) ou rode
[audit-collections-integrity.mjs](./scripts/audit-collections-integrity.mjs)
(`--engine postgres|firestore|mongodb`). Valide RLS, policies permissivas,
`SECURITY DEFINER` sem `search_path`, BOLA (`User A` vs `User B`), FKs sem
índice e referências soft/órfãos.

### Fase 5 — Performance e Custo (FinOps)
Leia [db-finops-rubric.md](./references/db-finops-rubric.md). Colete Core Web
Vitals (LCP ≤ 2,5 s, INP ≤ 200 ms, CLS ≤ 0,1; TTFB ≤ 800 ms como diagnóstico),
execute [k6-homolog-smoke.js](./scripts/k6-homolog-smoke.js) validando `p(95)`
e `p(99)`, rode `EXPLAIN` (evite `ANALYZE` fora de transação `READ ONLY`), e
audite desperdícios FinOps: listagens sem `.range()`/`.limit()`, canais
Realtime sem `removeChannel`, polling do worker, cron e consumo de tokens IA.

### Fase 6 — Consolidação e Relatório ISO/IEC 25010:2023
Leia [report-template.md](./references/report-template.md) e salve o artefato
final em `artifacts/homolog-audit/relatorio-auditoria-homolog-<RUN_ID>.md`, com
decisão Go/No-Go, scorecard das 9 características, matriz completa de
funcionalidades, catálogo P0–P3 (evidência, causa raiz, patch sugerido) e
resumo de integridade/FinOps.

## Comandos Principais

Consulte [scripts/README.md](./scripts/README.md) para pré-requisitos e
configurações manuais (Browser Actuation Rules e MCP somente leitura).

```powershell
# Ajuda do script de integridade (caixa-preta)
node .agents/skills/homolog-audit-e2e/scripts/audit-collections-integrity.mjs --help

# Auditoria de integridade Supabase/Postgres (requer HOMOLOG_PG_URI e pacote pg)
node .agents/skills/homolog-audit-e2e/scripts/audit-collections-integrity.mjs --engine postgres --sample 500

# Injeção de falhas (Playwright)
$env:TARGET_BASE_URL = "https://homolog.exemplo.com.br"
$env:FAULT_TARGETS_FILE = ".agents/skills/homolog-audit-e2e/scripts/fault-targets.json"
npx playwright test --config .agents/skills/homolog-audit-e2e/scripts/playwright.audit.config.ts audit-error-handling.spec.ts

# Layout responsivo e acessibilidade WCAG 2.1 AA
$env:AUDIT_ROUTES = "/app,/app/inbox,/app/deals,/app/knowledge,/app/settings"
npx playwright test --config .agents/skills/homolog-audit-e2e/scripts/playwright.audit.config.ts audit-a11y-layout.spec.ts

# Carga controlada k6
k6 run -e TARGET_BASE_URL=$env:TARGET_BASE_URL -e K6_ENDPOINTS="/api/health" .agents/skills/homolog-audit-e2e/scripts/k6-homolog-smoke.js
```
