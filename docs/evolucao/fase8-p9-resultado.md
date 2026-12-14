# Resultado P9 — Agentes Proativos (Aquecimento, Follow-up, Reativação e Pós-Reunião)

- **Branch:** `feat/evolucao-p9-proativos` (base `f5af565`)
- **Migration:** `supabase/migrations/0033_proactive_agents.sql` (+ `.rollback.sql`) — 100% aditiva (`proactive_rules`, `proactive_allowlist`, `proactive_dispatches` com `dedupe_key` único), RLS `public.is_member(workspace_id)`, sem alterar tabelas existentes.
- **Chave (`feature-keys.ts`):** `proactive_agents` (`available: true`, `adminOnly: true`, **`false` por padrão**) + defaults seguros: `proactive_dry_run: true`, `proactive_enforce_allowlist: true`, `proactive_max_per_hour: 30`, `proactive_quiet_start: "21:00"`, `proactive_quiet_end: "08:00"`.

## Entregas
1. **Motor proativo & salvaguardas (`src/lib/runtime/proactive.ts` + `.test.ts`):**
   - `isWithinAllowedHours` (silêncio noturno em `America/Sao_Paulo`), `isEligibleForProactive` (bloqueia `opted_out_at`, `status !== 'bot'`, `isBotPaused`, fora do horário, fora da allowlist, limite/hora, `max_attempts`, e lead que já respondeu), `buildProactiveDedupeKey`.
   - `runProactiveAgents()`: com `proactive_agents=false`, zero disparos/queries; com `dry_run=true` (padrão), grava simulação sem chamar `waSendText`; respeita janela 24h na API oficial (exige `template_name`); erros por régua isolados em `try/catch`.
2. **Worker (`src/lib/runtime/worker.ts`):** `runProactiveAgents()` no `tick()` isolado em `try/catch` sob `acquire_lock("job:proactive_agents", 55)`.
3. **UI & Ações:** `WorkspaceFeaturesTab.tsx` / `features-actions.ts` (parâmetros de simulação/allowlist/silêncio/teto) + `proactive-actions.ts` + `ProactiveRulesManager.tsx` em `/app/agents` (CRUD de réguas, allowlist e tabela de simulações `dry_run`).

## Portão de verificação
- `npx tsc --noEmit`: 0 erros
- `npm test`: 37 arquivos / 247 testes passed / 0 falhas (`multi-company-guard` e `proactive.test.ts` OK)
- `npm run build`: OK (62 rotas + Proxy + `dist/worker.mjs`)
- `.next/static`: 62 arquivos / 2354.88 KB | `dist/worker.mjs`: 1269.32 KB
- `npm run test:e2e:public`: validado antes do commit
