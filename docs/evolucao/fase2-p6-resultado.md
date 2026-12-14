# Fase 2 — Pacote P6 (Segurança: MFA TOTP, Perfil Visualizador e Trilha de Auditoria)

**Branch:** `feat/evolucao-p6-seguranca` (baseada no commit `bbb62c3`, merge da Fase 1 em `evolucao/integracao`, sem push)  
**Data:** 2026-12-13  
**Escopo:** 100% aditivo e multiempresa (`multi-company-guard.test.ts` verde), preservando integralmente os 7 perfis legados e sem regressão para usuários ou workspaces sem MFA ativo.

---

## 1. Commits realizados

| Hash | Descrição |
| --- | --- |
| `0889906` | `test(rbac): caracterizacao exaustiva da matriz RBAC e maskSecrets` |
| `855e930` | `feat(rbac): adiciona perfil visualizador e bloqueia edicao no CMS em modo leitura` |
| `55a0734` | `feat(security): fechar lacunas RBAC, bloquear exportacao para visualizador e ampliar logAudit` |
| `c8f3892` | `feat(mfa): helper puro de avaliacao AAL2/obrigatoriedade e testes` |
| `2a08f0f` | `feat(mfa): integrar verificacao AAL2 no login, callback, proxy e gate de workspace` |
| `b81e6b6` | `feat(p6): UI/actions MFA TOTP, filtros de auditoria e runbook` |

---

## 2. Resumo do que foi entregue

1. **Caracterização + Perfil `visualizador` (`src/lib/crm/rbac.ts`, `src/lib/crm/rbac-matrix.test.ts`, `src/lib/cms/permissions.ts`):**
   - Matriz completa travada antes da alteração para todos os 7 perfis atuais (`administrador`, `gerente_comercial`, `vendedor`, `gerente_suporte`, `atendente`, `marketing`, `financeiro`) × 29 recursos × 7 ações (`A, C, R, U, D, P, E`), além de `normalizeProfile`, `wouldRemoveLastAdmin` e `maskSecrets`.
   - Adicionado o 8º perfil `"visualizador"` em `AccessProfile`, `PROFILES` e matriz `M` com leitura (`"R:ALL"`) nos 21 recursos operacionais e acesso vazio (`""`) em `brand`, `users`, `profiles`, `plan`, `security`, `privacy`, `audit` e `exports` (zero `A/C/U/D/P/E`).
   - Em `src/lib/cms/permissions.ts`, `resolveCmsEffectiveRole` impede que `visualizador` ou `isReadOnlyGroupViewer` assuma `editor_conteudo`, liberando apenas leitura e bloqueando mutações em `assertEmpreendimentoAccess` / `assertCmsAdminGeral`.

2. **Fechamento de lacunas RBAC, exportações e auditoria (`try/catch` isolado):**
   - Guardas `getCrmContext` + `assertCan` e `logAudit` adicionados em `src/app/app/actions.ts` (mantendo `signOut`), `src/app/app/agents/actions.ts`, `src/app/app/knowledge/actions.ts`, `src/app/app/templates/actions.ts`, `src/app/app/connections/actions.ts`, `src/app/app/connections/whatsapp-actions.ts`, `src/app/app/settings/evolution-actions.ts`, `src/app/app/inbox/context-actions.ts` (`quickDealFromInbox` exige `deals:C`, mais auditoria em transferência/arquivamento/exclusão) e `src/app/app/company/multi-company-actions.ts` (`createCompanyWorkspaceAction` bloqueia `visualizador`).
   - Exportações client-side em `src/components/crm/CompaniesManager.tsx` (`src/app/app/crm/companies/page.tsx`) e `src/components/tickets/TicketsManager.tsx` (`src/app/app/tickets/page.tsx`) passam a respeitar `canExport={ctx.can("exports", "E")}`, ocultam o botão para `visualizador` e registram `logExportAuditAction` via `src/app/app/company/audit-actions.ts`.

3. **MFA TOTP e fluxo de Login / Callback / Proxy / Layout:**
   - Helpers puros e testes em `src/lib/crm/mfa.ts` e `src/lib/crm/mfa.test.ts` (`shouldChallengeMfa`, `hasVerifiedTotpFactor`, `shouldRequireMfaEnrollment`).
   - Endpoint leve `src/app/api/auth/audit/route.ts` para eventos `login_success`, `login_failed`, `mfa_verified`, `mfa_failed`, `mfa_enrolled` e `mfa_unenrolled` via `logAudit` em `try/catch` (usando `maskSecrets`, sem vazar token/segredo).
   - `src/app/login/page.tsx`, `src/app/auth/callback/route.ts` e `src/proxy.ts` checam `getAuthenticatorAssuranceLevel()` localmente em `try/catch`: desafiam o código TOTP de 6 dígitos **somente** quando `nextLevel === "aal2" && currentLevel === "aal1"`. Usuários sem MFA mantêm o fluxo idêntico ao atual.
   - `src/app/app/layout.tsx` reaproveita `session.settings` já carregados (zero query extra de banco) e, quando `isFeatureEnabled(settings, "mfa_required_roles")` está ativo e o usuário não possui fator TOTP verificado, renderiza `src/components/company/MfaRequiredGate.tsx` direcionando para `/app/company?aba=user_profile&mfa_enroll=1` (sem loop de redirecionamento).

4. **Administração de MFA, Perfil do Usuário, Filtros de Auditoria e Runbook:**
   - `src/lib/workspace/feature-keys.ts` (e `feature-keys.test.ts`): apenas `mfa_required_roles.available` alterado para `true`.
   - `src/app/app/company/mfa-actions.ts` (+ `mfa-actions.test.ts`): `setWorkspaceMfaRequirementAction` (exige `administrador` + salvaguarda de o próprio admin já possuir fator TOTP verificado; grava `mfa_required_profiles: "all"` preservando o restante de `settings`), `resetMemberMfaAction` (reset administrativo via service role + `logAudit`) e `listAuditLogsFilteredAction` (filtros por usuário, ação e intervalo de datas até 500 registros).
   - UI em `src/components/company/MfaSetupCard.tsx` (`UserProfileTab` em `GroupsAndProfileTabs.tsx`), `src/components/company/MfaAdminCard.tsx` e `src/components/company/AuditLogsPanel.tsx` (`CompanyAdminManager.tsx` na aba **LGPD & Auditoria** com suporte a `?aba=` em `src/app/app/company/page.tsx`) + atalho discreto de segurança em `src/components/layout/TopBar.tsx`.
   - Documentação operacional em `docs/evolucao/OPERACAO.md` (seção `8. MFA (TOTP) no Supabase Auth Self-Hosted e Recuperação`).

---

## 3. Portão de Qualidade Observado (após último commit de código `b81e6b6`)

| Verificação | Resultado | Observação |
| --- | --- | --- |
| `npx tsc --noEmit` | **0 erros** | Exit code `0` |
| `npm test` (Vitest) | **17 arquivos, 125 testes passed, 0 falhas** | Inclui `rbac-matrix.test.ts` (8), `mfa.test.ts` (6), `mfa-actions.test.ts` (4), `feature-keys.test.ts` (4), `multi-company-guard.test.ts` (2) |
| `npm run build` (`next build` + `build:worker`) | **OK (exit code 0)** | 57 rotas (`4 ○`, `53 ƒ` + `ƒ Proxy`), `dist/worker.mjs` compilado em `125ms` |
| Orçamento `.next/static` | **`2331.16 KB` (`60` arquivos)** | `+27.50 KB` (`+1.19%`) vs Fase 1 (`2303.66 KB`); `+1.47%` vs baseline (`2297.40 KB`) — dentro do limite `+5%` |
| Libs pesadas no cliente (`.next/static/chunks`) | **0 ocorrências** | Varredura por `unpdf`, `pdfjs`, `mammoth`, `read-excel-file`, `xlsx`, `exceljs`, `qrcode` |
| `dist/worker.mjs` | **`1077.87 KB`** | `0 KB` de delta vs Fase 1 (`1077.87 KB`) |
| `npm run test:e2e:public` | **7 passed (`4.8s`)** | Executado contra `next start` na porta `3106` |

---

## 4. Nota de integração para `@testplan`

Em `evolucao/integracao` (após os merges de P1 e P2), o pacote P2 alterou `src/lib/workspace/feature-keys.ts` (`auto_deal_from_conversation.available: true`) e `src/lib/workspace/feature-keys.test.ts`. No merge de P6, basta manter ambos `auto_deal_from_conversation` e `mfa_required_roles` com `available: true` nesses dois arquivos; todos os demais 35 arquivos de P6 não sobrepõem P1 nem P2.

---

## 5. Teste manual recomendado no ambiente local

1. Login normal sem MFA em usuário sem fator cadastrado → entra direto em `/app` sem nenhuma etapa extra.
2. Acessar **TopBar → Segurança** (`/app/company?aba=user_profile`) → cadastrar TOTP (QR Code + código de 6 dígitos) → sair e entrar novamente → tela `/login` exibe a etapa de código TOTP antes de liberar `/app`.
3. Na aba **LGPD & Auditoria**, testar filtros de usuário/ação/data em `Trilha de Auditoria` e validar o toggle de exigência de MFA para a empresa (somente após o admin possuir TOTP verificado).
4. Convidar/atribuir usuário com perfil `Visualizador` e confirmar ausência do botão de exportação em Empresas/Chamados e bloqueio de mutações.

---

## 6. Rollback

- Desligar rapidamente a exigência por workspace sem código: atualizar `settings.features.mfa_required_roles = false` no workspace afetado ou usar o botão na aba **LGPD & Auditoria**.
- Resetar fator TOTP de um usuário preso: via UI (**Resetar MFA** por outro administrador) ou via CLI documentado em `docs/evolucao/OPERACAO.md` seção `8.3`.
- Reverter o pacote completo no Git: `git revert -m 1 <merge_p6_sha>` em `evolucao/integracao`.
