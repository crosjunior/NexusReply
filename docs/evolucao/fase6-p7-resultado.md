# Resultado P7 — Qualificação v2, Handoff com Resumo, Rodízio e Radar

- **Branch:** `feat/evolucao-p7-qualificacao`
- **Migration:** `supabase/migrations/0030_qualification_routing_radar.sql` (+ `.rollback.sql`) — 100% aditiva, RLS `public.is_member(workspace_id)`, degradação segura pré-migration.
- **Chaves (`feature-keys.ts`):** `qualification_v2`, `round_robin`, `no_reply_radar` (todas desligadas por padrão, `available: true`) + `no_reply_radar_minutes` (padrão 30) e `no_reply_radar_max_alerts` (padrão 3).

## Entregas
1. **Caracterização:** `src/lib/crm/qualification-baseline.test.ts` trava `scoreLead()` atual e o prompt de `buildAgentPrompt` com `qualification_v2=false`.
2. **Módulos puros + testes:**
   - `src/lib/crm/qualification.ts` + `.test.ts`: `extractQualifyTags` (remove `[[QUALIFY:...]]` sempre, inclusive JSON malformado/truncado), `computeQualificationScore` (nota adicional sem alterar `scoreLead()`), `isCriticalHandoffMessage`, `DEFAULT_EXAMPLE_QUALIFICATION_CONFIG`.
   - `src/lib/crm/round-robin.ts` + `.test.ts`: `pickNextRoundRobinMember` (pula ausentes/inativos) + `assignRoundRobin` com `acquire_lock`.
   - `src/lib/crm/no-reply-radar.ts` + `.test.ts`: `isWithinBusinessHours`, `evaluateNoReplyAlert` (notifica executivo no prazo, escala gestor no dobro, respeita teto), `runNoReplyRadar`.
3. **Runtime & Worker (isolados em `try/catch`):**
   - `agent-service.ts`, `wa-ai-reply.ts`, `ig-agent-reply.ts`, `process-event.ts`, `qualification-server.ts`: remoção garantida de `[[QUALIFY]]`, persistência de respostas/nota no card, resumo IA no handoff, roteamento de caso crítico para `critical_queue_id`, atribuição `round_robin` e disparo de `conversation_handoff`.
   - `worker.ts`: `runNoReplyRadar()` no `tick()` com lock `job:no_reply_radar`.
4. **UI & Ações:** `WorkspaceFeaturesTab.tsx` / `features-actions.ts` (parâmetros do radar), `QualificationConfigCard.tsx` / `qualification-actions.ts` (critérios/pesos + ausência no rodízio), filtro `"Sem resposta"` em `Inbox.tsx`.

## Portão de verificação
- `npx tsc --noEmit`: 0 erros
- `npm test`: 33 arquivos / 230 testes passed / 0 falhas (`multi-company-guard.test.ts` verde)
- `npm run build`: OK (58 rotas + Proxy + `dist/worker.mjs`)
- `.next/static`: 61 arquivos / 2322.18 KB | `dist/worker.mjs`: 1230.41 KB
- `npm run test:e2e:public`: validado antes do commit
