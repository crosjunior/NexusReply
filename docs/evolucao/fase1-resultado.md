# Resultado da Fase 1 — Fundação (Branch `feat/evolucao-fundacao`)

Base: `evolucao/integracao` (`cbe2dcc`)  
Branch de entrega: `feat/evolucao-fundacao`  
Workspace: `C:\Users\carlo\.gemini\antigravity\worktrees\049fa02c-5238-4e8b-b153-f55852669951\swarm-foundation-943c080e`

---

## 1. Portão de Qualidade (Resultados Observados)

| Critério | Baseline (`cbe2dcc`) | Fase 1 (`feat/evolucao-fundacao`) | Status |
|---|---|---|---|
| `npx tsc --noEmit` | `0` erros | `0` erros | OK |
| `npm test` (Vitest) | `8` arquivos / `87` testes | `14` arquivos / `107` testes (`0` falhas, `829ms`) | OK (+20 testes) |
| `npm run build` | `56` rotas (`4 ○`, `52 ƒ`) + Proxy | `56` rotas (`4 ○`, `52 ƒ`) + Proxy; `next build` + `build:worker` código `0` | OK |
| `.next/static` (orçamento < +3%) | `60` arquivos / `2297.4 KB` | `60` arquivos / `2303.67 KB` (`+6.27 KB`, `+0.27%`) | OK |
| `dist/worker.mjs` | `1077.10 KB` | `1077.87 KB` (`+0.77 KB`, `+0.07%`) | OK |
| `npm run test:e2e:public` | — | `7 passed` (`9.2s`) | OK |
| `npm run test:e2e` | — | `7 passed`, `1 skipped` (`smoke.auth.spec.ts` sem `E2E_EMAIL`/`E2E_PASSWORD`) | OK |

### Justificativa do delta de bundle (`.next/static`)
- Aumento total de **`+6.27 KB` (`+0.27%`)**, muito abaixo do limite de `3%` (`2366.3 KB`), sem adição de nenhuma biblioteca pesada no bundle cliente (`@playwright/test` é exclusivamente `devDependency`).
- O acréscimo de `6.27 KB` corresponde unicamente ao componente `WorkspaceFeaturesTab.tsx` e ao catálogo puro `src/lib/workspace/feature-keys.ts` na rota `/app/company`. As demais rotas existentes mantiveram seus tipos (`○` / `ƒ`) e chunks inalterados.

---

## 2. Entregas Realizadas

1. **Caracterização `/api/health` (`src/app/api/health/route.test.ts`):** trava o contrato legado (`200` com `{ ok, db_ms, jobs_due, webhook_failed }` e `503` com `{ ok: false, error }`) antes das extensões de P17.
2. **Registro puro de recursos (`src/lib/workspace/feature-keys.ts` + `.test.ts`):** `WorkspaceFeatureKey` com as 7 chaves (`auto_deal_from_conversation`, `bot_control_v2`, `optout_lgpd`, `message_batching`, `audio_transcription`, `instagram_ai_agent`, `mfa_required_roles`), todas com `available: false` e desligadas por padrão, `isFeatureEnabled(settings, key)` e `getFeatureConfig(settings)` com os defaults aprovados.
3. **Helper servidor (`src/lib/workspace/features.ts` + `.test.ts` + `src/lib/cache/server-ttl.ts`):** `loadWorkspaceSettingsCached(workspaceId)` com `React.cache` por request + `workspaceSettingsCache` (`TtlCache` de 15s invalidado por `invalidateWorkspaceCache`) e `isWorkspaceFeatureEnabled(workspaceId, key)` isolado em `try/catch -> false`. Validado no build do worker (`esbuild --conditions=react-server`).
4. **Server Action (`src/app/app/company/features-actions.ts` + `.test.ts`):** `saveWorkspaceFeaturesAction` com `getCrmContext` + `assertCan(ctx, "company_profile", "U")`, validação `zod` apenas das chaves registradas e com `available: true`, read-modify-write preservando `business_hours`/`channel_routing`, `logAudit`, `invalidateWorkspaceCache` e checagem de fator TOTP verificado para `mfa_required_roles`.
5. **UI (`src/components/company/WorkspaceFeaturesTab.tsx` + `CompanyAdminManager.tsx`):** nova aba `"Recursos e IA"` com exibição de nome, descrição, pacote, estado, badge `"Em breve"` desabilitado quando `available === false`, modo leitura para quem não edita e feedback com `<Feedback />`.
6. **P17 Heartbeat (`0023_worker_heartbeat.sql` + `.rollback.sql`, `worker.ts`, `cron/tick/route.ts`, `api/health/route.ts`, `.env.example`, `worker-heartbeat.test.ts`, `health/route.test.ts`):** tabela `public.worker_heartbeats` com RLS habilitada sem policies públicas; upsert isolado ao final de `tick()` (`workerId` via env/hostname-pid ou `"cron"` no endpoint HTTP); campos aditivos `worker_ok`, `worker_last_tick_at` e `worker_age_s` em `/api/health` sem alterar `ok` nem o HTTP status.
7. **Guarda Multiempresa (`src/lib/company/multi-company-guard.test.ts`):** falha em `npm test` se `villamar`, `mendes` ou `conexaoagil` surgirem em novos arquivos de `src/` (fora da allowlist congelada dos 27 arquivos legados) ou em migrations `> 0022`.
8. **Playwright Smoke (`playwright.config.ts`, `tests/e2e/smoke.public.spec.ts`, `tests/e2e/smoke.auth.spec.ts`, `package.json`, `.gitignore`, `.env.example`):** `@playwright/test` em `devDependencies`, scripts `test:e2e` e `test:e2e:public`, Chromium instalado e smoke público 100% verde.
9. **Documentação Operacional (`docs/evolucao/DECISOES.md`, `docs/evolucao/OPERACAO.md`, `docs/RUNBOOK.md`):** decisões finais registradas literalmente; guia P17 completo (diagnóstico somente leitura, limpeza segura sem `docker volume prune` preservando `replyflow:prev`, proposta de log rotation para revisão sem editar `docker-compose.yml`, alerta externo gratuito e teste de parada do worker, homologação, checklist de deploy e roteiro de treinamento genérico).
