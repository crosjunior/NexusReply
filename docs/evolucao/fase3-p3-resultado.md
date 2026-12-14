# Resultado da Fase 3 — Pacote P3 (Branch `feat/evolucao-p3-controle-bot`)

Base: `evolucao/integracao` (`7d8bddb`)  
Branch de entrega: `feat/evolucao-p3-controle-bot`  
Workspace: `C:\Users\carlo\.gemini\antigravity\worktrees\049fa02c-5238-4e8b-b153-f55852669951\swarm-msgflow-64608de8`

---

## 1. Portão de Qualidade (Resultados Observados)

| Critério | Baseline (`37b30ab`) | Fase 2 — P2 (`8954c8c`) | Fase 3 — P3 (`feat/evolucao-p3-controle-bot`) | Status |
|---|---|---|---|---|
| `npx tsc --noEmit` | `0` erros | `0` erros | `0` erros | OK |
| `npm test` (Vitest) | `8` arquivos / `87` testes | `17` arquivos / `126` testes | `24` arquivos / `189` testes (`0` falhas, `3.52s`) | OK |
| `npm run build` | `56` rotas + Proxy | `56` rotas + Proxy | `56` rotas (`4 ○`, `52 ƒ`) + Proxy; `next build` + `build:worker` código `0` | OK |
| `.next/static` (orçamento < +3%) | `60` arquivos / `2297.4 KB` | `60` arquivos / `2319.24 KB` | `60` arquivos / `2351.4 KB` (`+2.35%` vs baseline) | OK |
| `dist/worker.mjs` | `1077.10 KB` | `1097.61 KB` | `1158.53 KB` (`1.1mb` / `1186330 B`) | OK |
| `npm run test:e2e:public` | — | `7 passed` | `7 passed` (`10.6s`) | OK |

### Justificativa do delta de bundle (`.next/static`)
- Delta acumulado sobre a baseline de `+2.35%` (abaixo do teto de `3%`), sem nenhuma biblioteca externa nova.
- Acréscimo decorrente exclusivamente dos controles de `bot_pause_hours` e `optout_keywords` em `WorkspaceFeaturesTab.tsx` e dos badges `Saiu (LGPD)` / `Pausado` com fallback de query em `Inbox.tsx`.

---

## 2. Entregas Realizadas (Commits Incrementais)

1. **Caracterização antes de alterar (`5788242` — `src/lib/runtime/process-event.test.ts`):** trava o comportamento com `bot_control_v2` e `optout_lgpd` desligados (`fromMe=true` no WhatsApp e `isEcho=true` no Instagram gravam outbound sem pausar; `"SAIR"` e `"#off"` seguem fluxo normal; webhook Evolution `fromMe=true` usa `after()` imediato).
2. **Migrations aditivas + rollbacks (`a2af690`):**
   - `supabase/migrations/0026_bot_control_and_optout.sql` (+ `.rollback.sql`): `conversations.bot_paused_until timestamptz` e `contacts.opted_out_at timestamptz` (sem alterar a `CHECK` constraint de `conversations.status`).
   - `supabase/migrations/0026_bot_control_and_optout_indexes.sql` (+ `.rollback.sql`): `create index concurrently if not exists idx_conversations_bot_paused_until on public.conversations (bot_paused_until) where bot_paused_until is not null;` em arquivo separado fora de transação.
3. **Módulo puro `src/lib/runtime/bot-control.ts` + `.test.ts` (`9d2fd2d`, 12 testes):**
   - `parseControlCommand` (`#off` / `#on`), `matchesOptOutPhrase` (normalização sem acentos/pontuação e proteção contra falsos positivos como `"quero sair do aluguel atual"`, `"preciso parar para pensar"`, `"posso cancelar a visita de amanhã?"`, `"não quero perder essa loja"`), `isBotPaused`, `isContactOptedOut`, `classifyOutgoingEcho`, `computePauseUntilIso` e `isMissingP3ColumnError`.
4. **Proteção contra corrida de eco Evolution (`626f7d5` — `src/app/api/webhooks/evolution/route.ts` + `process-event.test.ts`):**
   - Quando `bot_control_v2` está ligado e `payload.fromMe === true`, enfileira `process_event` com delay de `6_000 ms` (`enqueue`, com fallback para `after()` em `try/catch`). Mensagens de entrada (`fromMe: false`) e workspaces com flag desligada continuam via `after()` imediato.
5. **Integração no runtime, worker, Inbox e automações (`abe307e`, `17c0bbb`):**
   - `src/lib/runtime/process-event.ts`: diferencia eco do bot (`messages.source === 'bot'`) de resposta humana pelo aparelho (`fromMe` / `isEcho`), aplica `#off`/`#on`, pausa por `bot_pause_hours` e auto-retoma após expiração; no `optout_lgpd`, grava `contacts.opted_out_at`, `consent_whatsapp = false`, `consent_marketing = false` e `consent_updated_at`, cria `privacy_requests` (`type='revoke_consent'`, `status='done'`), cancela sessões/jobs pendentes, envia 1 confirmação, mantém reaberturas futuras em `status='human'` sem 2ª confirmação. Tudo com `try/catch` isolado e fallback pré-migration `0026`.
   - `src/app/app/actions.ts` (`sendAgentMessage`): intercepta `#off` e `#on` localmente sem enviar ao WhatsApp/Instagram (bloqueando `#on` se `opted_out_at` preenchido) e renova `bot_paused_until` nos envios humanos pela Inbox.
   - `src/lib/runtime/worker.ts`: guarda em `runJob` (`resume_session`, `send_effects`) para contatos com opt-out ou pausa ativa, além de `resumeExpiredBotPauses()` no `tick()` com lock distribuído `acquire_lock("job:resume_bot_pauses", 55)`.
   - `src/lib/crm/automation-runner.ts`: pula automações quando `optout_lgpd` está ligado e o contato possui `opted_out_at`.
6. **Registro de chaves e UI (`23cd50e`):**
   - `src/lib/workspace/feature-keys.ts` (+ `.test.ts`): `bot_control_v2.available = true` e `optout_lgpd.available = true` (desligados por padrão).
   - `src/components/company/WorkspaceFeaturesTab.tsx` + `src/app/app/company/features-actions.test.ts`: inputs de `bot_pause_hours` (1–720h) e `optout_keywords` em pt-BR.
   - `src/components/inbox/Inbox.tsx`: seleção resiliente de `bot_paused_until` e `opted_out_at` (com fallback automático pré-migration `0026`), badges `Saiu (LGPD)` e `Pausado · <tempo>`, suporte a `source === 'system'` e refresh de lista ao enviar mensagem/comando.

---

## 3. Como Desfazer e Próximos Passos

- **Reversão instantânea:** desligar `bot_control_v2` e/ou `optout_lgpd` em `/app/company` → aba `Recursos e IA`.
- **Rollback SQL (se migrations `0026` tiverem sido aplicadas):** executar `supabase/migrations/0026_bot_control_and_optout_indexes.rollback.sql` (fora de transação) e `supabase/migrations/0026_bot_control_and_optout.rollback.sql`.
- **Aplicação pelo usuário:** rodar primeiro `0026_bot_control_and_optout.sql` e depois `0026_bot_control_and_optout_indexes.sql` fora de transação no SQL Editor / `psql`; o código já opera em fallback seguro enquanto a migration não for aplicada.
