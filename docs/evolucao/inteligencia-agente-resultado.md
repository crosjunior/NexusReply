# Inteligência Conversacional, Memória por Sessão & Agenda V2 — Resultado

Branch: `feat/evolucao-inteligencia-agente` (base `evolucao/integracao` @ `6bf0cff`, zero migration, 100% multiempresa).

## 1. Resolução automática de unidade única / especialista + unidade por canal
- `src/lib/crm/areas.ts`: adicionado `empreendimento_id?: string | null` em `ChannelRoutingRule` e `resolveChannelRouting`.
- `src/app/app/settings/routing-actions.ts`, `src/app/app/settings/page.tsx`, `src/components/settings/ChannelRoutingCard.tsx`: persistência de `channel_routing[accountId].empreendimento_id` e seletor **Unidade / Empreendimento do Canal** (`Todas as unidades (Triagem automática)` por padrão).
- `src/lib/cms/orchestrator.ts` + chamadores (`wa-ai-reply.ts`, `ig-agent-reply.ts`, `site-agent-reply.ts`): repasse de `forceEmpreendimentoId: routing.empreendimento_id ?? null` e `resolveAutoSingleUnit` — resolve automaticamente sem menu `1..N` quando `baseAgent.id` corresponde ao `agente_customizado_id` de exatamente 1 unidade ativa OU quando não há agente `orquestrador` ativo e exatamente 1 unidade possui especialista ativo.

## 2. Saudação educada (horário de Brasília + primeiro nome)
- `src/lib/cms/greeting.ts`: `buildSessionGreeting({ hour, contactName, userMessage })`, `extractCleanFirstName` (ignora telefones/números/handles/genéricos) e `resolveGreetingSalutation` (`Bom dia` / `Boa tarde` / `Boa noite` em `America/Sao_Paulo`, respeitando a saudação do cliente).
- `src/lib/cms/orchestrator.ts` e `src/lib/ai/agent-service.ts`: menu multi-unidade cumprimenta educadamente por horário + nome; prompts distinguem turno contínuo recente (`< 2h`, sem repetir saudação) de início de nova sessão (`>= 2h` ou sem turno anterior do assistente).

## 3. Isolamento temporal de sessão na memória
- `src/lib/runtime/effects.ts`: `filterSessionMessagesByGap` + `loadSessionHistory(conversationId, maxGapHours = 6)` (e `loadHistory` compatível) descartam mensagens anteriores a hiato `> 6h` entre turnos ou em relação ao instante atual.
- `src/lib/cms/orchestrator.ts`: `resolveEffectiveUserQuery` encerra imediatamente (`resumedFromHistory: false`) quando o turno imediatamente anterior ao menu é saudação pura (inclusive combinações como `"Oi, boa tarde! Tudo bem?"`), sem varrer mensagens antigas.
- `orchestrator.ts` e `agent-service.ts`: `openTicketsCount` só é exibido se `> 0`, com regra explícita proibindo mencionar chamados/assuntos de atendimentos passados se o cliente não perguntou nesta conversa.

## 4. Agendamento inteligente + convite real (`ORGANIZER` / `ATTENDEE`)
- `src/lib/calendar/invite.ts` (re-exportado em `src/lib/calendar/service.ts`):
  - `getUpcomingAppointmentForContact`, `hasRecentScheduledAppointment` (trava anti-repetição 30 min), `sanitizeHallucinatedCalendarUrls`, `buildSchedulingPromptSection`, `processScheduleTagsInReply`, `buildAppointmentIcs` (RFC 5545 `METHOD:REQUEST` com `ORGANIZER` e `ATTENDEE`), `signAppointmentIcsToken`/`verifyAppointmentIcsToken`/`buildSignedAppointmentIcsUrl` (HMAC `crypto.ts`) e `formatAppointmentConfirmationBlock`.
- `src/app/api/public/appointments/[id]/ics/route.ts`: endpoint assinado `GET /api/public/appointments/[id]/ics?t=...` devolvendo `text/calendar; charset=utf-8; method=REQUEST`.
- `wa-ai-reply.ts`, `ig-agent-reply.ts`, `site-agent-reply.ts`: processam `[[SCHEDULE:ISO|Título|email_opcional]]` (inclusive vindo do `cmsResult.reply`), capturam/salvam `contacts.email` em `try/catch`, removem URLs `action=TEMPLATE` alucinadas e bloqueiam duplicação.

## 5. Validação (Portão Completo)
- `npx tsc --noEmit`: **0 erros**
- `npm test`: **45 arquivos / 290 testes verdes** (incluindo `src/lib/cms/agent-intelligence.test.ts` 11/11 e `multi-company-guard.test.ts` 2/2)
- `npm run build`: **OK** (`next build` + `dist/worker.mjs` 2.1mb, rota `/api/public/appointments/[id]/ics` compilada)
- `npm run test:e2e:public`: **7/7 verdes** (8.1s)
