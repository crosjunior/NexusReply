# Fase 8 — Pacote P10: Dashboard e KPIs do Piloto + Relatório Final

Branch: `feat/evolucao-p10-piloto` (base `evolucao/integracao` @ `f5af565`).
Somente leitura sobre tabelas operacionais, 100% aditivo, multiempresa e sem feature flag.

## Entregas
1. **Migrations + Rollbacks:**
   - `supabase/migrations/0034_pilot_dashboard.sql` (+ `.rollback.sql`): tabela `public.pilot_configs` (`workspace_id`, `pilot_start_date`, `goals`, RLS `public.is_member(workspace_id)`) e função `public.get_pilot_kpis(p_workspace_id, p_start, p_end, p_channel, p_owner_id)` agregando no banco (limite máximo 90 dias): 1ª resposta bot vs humano (`percentile_cont(0.5)` e `0.9`), leads novos/qualificados, reuniões marcadas/realizadas/no-show (`appointments.attendance_status`), conversão por etapa e ganhos, desempenho por executivo, atividades da IA (mensagens bot, handoffs, proativos se P9 existir, custo tokens) e evolução semanal.
   - `supabase/migrations/0035_pilot_dashboard_indexes.sql` (+ `.rollback.sql`): arquivo separado fora de transação com `CREATE INDEX CONCURRENTLY IF NOT EXISTS` em `messages(workspace_id, direction, source, created_at)` e `conversations(workspace_id, created_at)`.
2. **Módulo e Testes:**
   - `src/lib/crm/pilot-kpis.ts`: funções puras (`computeFirstResponseStats`, `computeQualificationRate`, `computeMeetingStats`, `buildWeeklyEvolution`, `clampPilotRange`, `percentile`) + loaders `loadPilotConfig` e `loadPilotKpis` (RPC com fallback seguro escopado por `workspace_id` se `0034` não aplicada).
   - `src/lib/crm/pilot-kpis.test.ts`: 7 testes cobrindo 1ª resposta bot vs humano (mediana/p90), taxa de qualificação, no-show, evolução semanal, limite de 90 dias e isolamento `ws-a` vs `ws-b`.
3. **UI e Exportação:**
   - `src/app/app/reports/pilot/page.tsx`, `src/app/app/reports/pilot/actions.ts` (`savePilotConfigAction` com `assertCan(ctx, "reports", "U")` + `logAudit`) e `src/components/reports/PilotDashboardClient.tsx` (filtros período/canal/executivo, configuração de início e metas, barras de progresso, evolução semanal e botão **"Imprimir / Exportar PDF"** via `@media print`).
   - `src/app/app/reports/page.tsx`: apenas link discreto `"Dashboard do Piloto"` no cabeçalho; queries e números existentes intactos.

## Validação
- `npx tsc --noEmit`: 0 erros.
- `npm test`: 37 arquivos / 249 testes passando (incluindo `multi-company-guard.test.ts` e `pilot-kpis.test.ts`).
- `npm run build`: OK (62 arquivos / 2.359,71 KB em `.next/static`; `dist/worker.mjs` 1.255,68 KB).
- `npm run test:e2e:public`: 7/7 passed (4.2s).
