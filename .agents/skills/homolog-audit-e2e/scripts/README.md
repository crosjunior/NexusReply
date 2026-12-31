# Scripts da Skill `homolog-audit-e2e`

## Pré-requisitos e Instalação

- **Node.js 22+** (já utilizado pelo projeto).
- **Playwright + axe-core + pg:** já instalados em `devDependencies`
  (`@playwright/test`, `@axe-core/playwright`, `pg`).
- **Opcional — Grafana k6:** necessário apenas para `k6-homolog-smoke.js`.

## Scripts NPM Convenientes

| Comando | Função |
| --- | --- |
| `npm run audit:email-sink` | Inicia SMTP + API HTTP local compatível com Mailpit (`127.0.0.1:1025` / `:8025`) |
| `npm run audit:e2e` | Executa `audit-error-handling.spec.ts` e `audit-a11y-layout.spec.ts` usando `playwright.audit.config.ts` |
| `npm run audit:db` | Roda `audit-collections-integrity.mjs --engine postgres` com `collection-relations.example.json` |

## Variáveis de Ambiente

| Variável | Uso |
| --- | --- |
| `TARGET_BASE_URL` | URL base do ambiente de homologação (obrigatória para Playwright e k6) |
| `E2E_EMAIL` / `E2E_PASSWORD` | Conta de teste de homologação (`User A`) para rotas autenticadas |
| `FAULT_TARGETS_FILE` | Caminho para `fault-targets.json` (default: `./fault-targets.json` já criado) |
| `AUDIT_ROUTES` | Lista separada por vírgula para `audit-a11y-layout.spec.ts` (default: `/login,/kickoff`) |
| `EMAIL_SINK_API_URL` | API da caixa de teste de e-mail (ex.: `http://127.0.0.1:8025/api/v1/messages`) |
| `REQUIRE_EMAIL_SINK` | Se `1`, falha o teste quando `EMAIL_SINK_API_URL` estiver vazia |
| `EMAIL_FORCE_SMTP` | Se `1`, força o mailer da app a enviar via `SMTP_HOST`/`SMTP_PORT` local (opt-in para testes/homologação, sem disparar Resend) |
| `HOMOLOG_PG_URI` | Connection string somente leitura do Postgres/Supabase de homologação |
| `K6_ENDPOINTS` | Rotas GET separadas por vírgula (default: `/api/health`) |
| `HOMOLOG_BEARER_TOKEN` | Token JWT opcional para rotas autenticadas no k6 |

## Caixa de E-mail Local (`local-email-sink.mjs`)

Zero dependências externas: aceita SMTP em `127.0.0.1` e expõe:
- `GET /health` → `{ ok: true, count }`
- `GET /api/v1/messages` → `{ total, messages: [...] }`
- `DELETE /api/v1/messages` → limpa a caixa

```powershell
# Exemplo: iniciar com portas customizadas
node .agents/skills/homolog-audit-e2e/scripts/local-email-sink.mjs --smtp-port 10255 --http-port 8025
```

## Configurações Manuais Externas (fora do repositório)

1. **Portão `PreToolUse` (`.agents/homolog-audit.config.json`):**
   - `homologHosts`: hosts permitidos sem confirmação no navegador (`localhost`, `127.0.0.1`, e o subdomínio de homologação quando criado).
   - `productionTargets`: alvos de produção (`crm.nexusia.work`, `i-01da7492f7f1b1f72`, `nr-supabase-db`, `/opt/replyflow`, `deploy-ssm.json`) — disparam `force_ask` (confirmação em 1 clique na UI, somente quando o usuário pedir explicitamente).
   - `forbiddenTargets`: infraestrutura legada/errada (`34.95.194.233`, `mbitkbgpkkrbilrdwawq`) — bloqueio rígido `deny`.
2. **Browser Actuation Rules (Antigravity Settings > Browser):** permita apenas
   o domínio de homologação em *Allow* e bloqueie produção em *Deny* quando a
   homologação dedicada estiver criada.
3. **MCP Supabase somente leitura (`~/.gemini/config/mcp_config.json`):** limite
   `enabledTools` a operações de consulta (`list_tables`, `execute_sql`,
   `get_advisors`, `list_migrations`, `list_extensions`, `query_logs`, etc.).
4. **Desligar o hook `PreToolUse` temporariamente:** em `.agents/hooks.json`,
   altere `"enabled": true` para `"enabled": false`.
5. **Limitação conhecida de hooks de workspace:** se o binário `node` não
   estiver no `PATH` ou houver timeout, hooks `PreToolUse` definidos no
   workspace falham abertos (*fail-open*) por design do Antigravity.
