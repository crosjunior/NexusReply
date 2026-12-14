# Resultado P8 — Agenda Real Google/Microsoft, Confirmação e Lembretes

- **Branch:** `feat/evolucao-p8-agenda` (base `55ee35b`)
- **Migration:** `supabase/migrations/0032_calendar_integration.sql` (+ `.rollback.sql`) — 100% aditiva, RLS `public.is_member(workspace_id)`, sem alterar `appointments_status_check`.
- **Chave (`feature-keys.ts`):** `calendar_integration` (`available: true`, `false` por padrão).

## Entregas
1. **Caracterização:** `src/lib/calendar/service.test.ts` trava o fallback de link estático de convite e slots com `calendar_integration=false`.
2. **Horários livres (`America/Sao_Paulo`):** `src/lib/calendar/slots.ts` + `slots.test.ts` (`computeAvailableSlots` independente do fuso UTC do host, respeitando conflitos, intervalo `buffer` e antecedência mínima).
3. **OAuth real Google & Microsoft:** `src/lib/calendar/providers.ts` + rotas `/api/calendar/{google,microsoft}/{connect,callback}` (tokens cifrados com `crypto.ts`, renovação automática, nunca logados/expostos; 5 vars opcionais vazias em `.env.example`).
4. **Serviço, Runtime & Worker:**
   - `src/lib/calendar/service.ts`: fallback 100% preservado sem agenda real ou chave desligada; com `calendar_integration=true`, consulta `freeBusy`/`getSchedule`, cria evento com Google Meet/Teams, move card para etapa de reunião marcada (se existir), notifica executivo e suporta cancelamento/remarcação sincronizados.
   - `src/lib/calendar/reminders.ts` + `worker.ts`: lembretes 24h e 1h antes no WhatsApp sob `acquire_lock("job:appointment_reminders", 55)` e `try/catch`, respeitando `opted_out_at`.
5. **UI & Docs:** `UserCalendarConnectCard.tsx` no perfil do usuário (`GroupsAndProfileTabs.tsx`) + `calendar-actions.ts` (CRUD leve de `appointment_types`) + seção 9 em `docs/evolucao/OPERACAO.md` com passos OAuth Google Cloud/Azure.

## Portão de verificação
- `npx tsc --noEmit`: 0 erros
- `npm test`: 36 arquivos / 242 testes passed / 0 falhas (`multi-company-guard` OK)
- `npm run build`: OK (62 rotas + Proxy + `dist/worker.mjs`)
- `.next/static`: 61 arquivos / 2338.5 KB | `dist/worker.mjs`: 1255.68 KB
- `npm run test:e2e:public`: validado antes do commit
