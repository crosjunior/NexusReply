# Plano de Testes Completo — Evolução NexusReply (Rodada P17, P1, P6, P2, P3, P4, P5)

Base de referência: [baseline.md](./baseline.md) (`37b30ab`, `tsc = 0 erros`, `vitest = 8 arquivos / 87 testes`, `next build + worker = OK`, `.next/static = 2297.4 KB`, `dist/worker.mjs = 1077.10 KB`).  
Escopo desta rodada (ordem recomendada): **P17 → P1 → P6 → P2 → P3 → P4 → P5**.

> **Princípio inegociável:** A aplicação é **MULTIEMPRESA** (multi-workspace / multi-company). Nenhuma implementação, teste ou configuração desta evolução pode conter lógica, ID, texto ou regra presa a uma empresa específica (ex.: Villamar / Grupo Mendes são apenas o primeiro cliente). Chaves de recurso vivem em configuração por workspace (`workspaces.settings`) com padrão **DESLIGADO**.

---

## 1. Pirâmide de Testes do Projeto

```text
          /  E2E Smoke (Playwright - @playwright/test em devDependency)  \
         /   Rotas públicas sempre; /app/* só com conta de TESTE via env \
        /-----------------------------------------------------------------\
       /   Integração de Fluxos, SQL/RLS e Guardas Estáticos (Vitest)      \
      /    Mocks de admin(), requireSession, after(); grep multiempresa     \
     /-----------------------------------------------------------------------\
    /  Unidade & Caracterização Obrigatórios (Vitest - src/**/*.test.ts)      \
   /   Trava comportamento atual (chave DESLIGADA) ANTES de cada mudança      \
  /---------------------------------------------------------------------------\
```

### 1.1. Camada 1 — Unidade e Caracterização (Vitest — obrigatório em toda fase)
- **Runner:** `npm test` (`vitest run`, configuração em `vitest.config.mts`, padrão `src/**/*.test.ts`).
- **Regra P0 Fase 3:** Antes de tocar qualquer fluxo existente que ainda não possua cobertura, escrever **testes de caracterização** que travem o comportamento atual (chave DESLIGADA) e só depois implementar o novo comportamento (chave LIGADA).
- **Convenção:** Mockar `server-only` (`vi.mock("server-only", () => ({}))`), `@/lib/supabase/admin` e chamadas HTTP externas (Meta Graph, Evolution API, OpenAI/Whisper). Nunca depender de banco real em `npm test`.

### 1.2. Camada 2 — Integração em Memória, Migrations e Guardas Estáticos
- Testes Vitest de integração simulando `processEvent`, `processWaEvent`, `tick`, Server Actions e helpers de feature flag entre múltiplos workspaces (`ws-a` vs `ws-b`).
- Guarda automatizado multiempresa (`src/lib/company/multi-company-guard.test.ts` — detalhado na seção 4).
- Validação estática em `supabase/migrations/`: verificar aditividade, idempotência (`IF NOT EXISTS`), presença de `workspace_id`, `ENABLE ROW LEVEL SECURITY`, policy `public.is_member(workspace_id)` e existência do par `NNNN_nome.rollback.sql`.

### 1.3. Camada 3 — Smoke Leve E2E (Playwright em `devDependency`)

Configuração exata proposta (a ser instalada e adicionada somente na fase de implementação de testes/P17, nunca na Fase 0):

1. **Dependência (`devDependencies`):** `@playwright/test` (`npm install -D @playwright/test` e `npx playwright install chromium` apenas quando for rodar E2E).
2. **`package.json` (scripts aditivos):**
   ```json
   "test:e2e": "playwright test",
   "test:e2e:public": "playwright test tests/e2e/smoke.public.spec.ts"
   ```
3. **`.gitignore` (aditivo):**
   ```gitignore
   playwright-report/
   test-results/
   ```
4. **`.env.example` (aditivo, opcional, sem valores):**
   ```env
   # ---- E2E Smoke (opcional, somente conta/workspace de TESTE) ----
   E2E_BASE_URL=http://localhost:3000
   E2E_EMAIL=
   E2E_PASSWORD=
   E2E_TEST_WORKSPACE_ID=
   ```
5. **`playwright.config.ts` (na raiz):**
   ```ts
   import { defineConfig, devices } from "@playwright/test";

   const baseURL = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";

   export default defineConfig({
     testDir: "./tests/e2e",
     timeout: 30_000,
     retries: 0,
     reporter: [["list"], ["html", { open: "never" }]],
     use: {
       baseURL,
       trace: "retain-on-failure",
     },
     projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
     webServer: process.env.E2E_BASE_URL
       ? undefined
       : {
           command: "npm run start",
           url: "http://127.0.0.1:3000/api/health",
           reuseExistingServer: true,
           timeout: 60_000,
         },
   });
   ```
6. **`tests/e2e/smoke.public.spec.ts` (sem login, nunca toca dados reais):**
   - `GET /` → status `< 400`, sem `console.error` / `pageerror`.
   - `GET /login` → renderiza campos de e-mail, senha e botão `Acessar Plataforma`.
   - `GET /kickoff` → status `200`, sem erro 500.
   - `GET /api/health` → status `200`, JSON contém `{ ok: true, db_ms, jobs_due, webhook_failed }`.
   - `GET /api/webhooks/evolution` → status `200`, JSON `{ ok: true }`.
   - `GET /api/webhooks/instagram` (sem `hub.verify_token` válido) → status `403`.
   - `GET /app` sem sessão → redireciona pelo `src/proxy.ts` para `/login?next=%2Fapp`.
7. **`tests/e2e/smoke.auth.spec.ts` (somente se `E2E_EMAIL` e `E2E_PASSWORD` de conta de TESTE existirem):**
   - Guard inicial:
     ```ts
     const email = process.env.E2E_EMAIL?.trim();
     const password = process.env.E2E_PASSWORD?.trim();
     test.skip(!email || !password, "E2E_EMAIL/E2E_PASSWORD não configurados (conta de TESTE). Pulando smoke autenticado.");
     ```
   - Faz login em `/login` com a conta de TESTE.
   - Se `E2E_TEST_WORKSPACE_ID` estiver definido, valida que o workspace ativo pertence ao ambiente de teste (nunca rodar mutações fora de workspace de teste).
   - Visita em modo somente leitura: `/app`, `/app/inbox`, `/app/deals`, `/app/knowledge`, `/app/settings`, `/app/company`, `/app/admin` (conforme perfil), verificando ausência de erro `500`, ausência de `pageerror` e presença do shell de navegação pt-BR.

---

## 2. Portão de Qualidade por Fase (Quality Gate)

Nenhuma fase passa para a próxima etapa ou para homologação sem cumprir **todos** os 6 critérios abaixo:

| # | Critério | Comando / Evidência | Regra de Aprovação |
|---|---|---|---|
| 1 | Tipagem | `npx tsc --noEmit` | `0` erros (igual à linha de base). |
| 2 | Testes Vitest | `npm test` | `100%` dos arquivos e testes verdes (87 existentes + testes de caracterização + testes novos do pacote). Zero `skip` ou asserção relaxada. |
| 3 | Build completo | `npm run build` | `next build` + `npm run build:worker` finalizam com código `0`. |
| 4 | Orçamento de bundle | Comparar saída do build e `.next/static` + `dist/worker.mjs` com `baseline.md` (`2297.4 KB` / `1077.10 KB`) | Rotas existentes mantêm seu tipo (`○`/`ƒ`) e não ganham libs pesadas (`pdf-parse`, `mammoth`, `xlsx`, `openai` etc.) em `.next/static/chunks`. |
| 5 | Smoke E2E | `npm run test:e2e:public` (e `npm run test:e2e` se `E2E_EMAIL`/`E2E_PASSWORD` de teste existirem) | Rotas públicas `100%` verdes; rotas autenticadas verdes ou explicitamente puladas por falta de credencial de teste. |
| 6 | Checklist do Verificador | Revisão do diff + SQL + UI | Todos os itens da Seção 7 marcados como conformes. |

---

## 3. Casos de Teste por Pacote (Derivados de "NÃO PODE QUEBRAR" e "ACEITE")

### P17 — Operação: homologação, disco, monitoramento e deploy
*Sem feature flag (aditivo em `/api/health` + tabela/coluna de heartbeat + documentação/scripts propostos).*

- **Estado Atual / Caracterização (ANTES de mudar):**
  - Alvo: `src/app/api/health/route.ts` (criar `src/app/api/health/route.test.ts`).
  - Travar que `GET /api/health` retorna HTTP `200` com `{ ok: true, db_ms: number, jobs_due: number, webhook_failed: number }` e HTTP `503` com `{ ok: false, error: string }` quando o banco falha.
- **Evolução / Aceite (DEPOIS):**
  - `/api/health` mantém exatamente as chaves existentes (`ok`, `db_ms`, `jobs_due`, `webhook_failed`) e apenas **acrescenta** campos novos opcionais/aditivos de heartbeat do worker (ex.: `worker_last_heartbeat_at`, `worker_alive` ou similar), nunca removendo nem renomeando campos atuais.
  - Se a tabela/coluna de heartbeat ainda não existir no banco (migration pendente) ou falhar a consulta de heartbeat, `/api/health` não quebra e continua retornando `ok: true` com os campos legados (degradação isolada via `try/catch`).
  - `src/lib/runtime/worker.ts`: `tick()` atualiza heartbeat em `try/catch` isolado — falha no registro de heartbeat nunca interrompe `claimJobs` nem `processStoredEvent`.
  - Documentação (`docs/RUNBOOK.md` ou equivalente, scripts de diagnóstico/limpeza, proposta de log rotation): validado que **nenhum** comando destrutivo é executado automaticamente e **nenhuma** credencial aparece nos docs.

---

### P1 — Leitura de PDF, DOCX e XLSX na base de conhecimento
*Sem feature flag por workspace (afeta somente novos uploads; fontes antigas ficam intactas).*

- **Estado Atual / Caracterização (ANTES de mudar):**
  - Alvo: `src/lib/knowledge/knowledge.test.ts` (expandir) + `src/lib/knowledge/parser.ts` + `src/lib/knowledge/limits.ts` + `src/lib/knowledge/search.ts`.
  - Travar que:
    - `detectDocumentSourceType` identifica `.md`, `.txt`, `.csv`, `.pdf`, `.docx`, `.xlsx`.
    - `parseAndChunkContent` para `md`, `txt` e `url` gera `contentJson` e `chunks` idênticos aos atuais, mantendo `splitTextIntoUploadParts` e `MAX_KNOWLEDGE_FILE_BYTES`.
    - `knowledgeArchiveCutoff` e `assertKnowledgeBaseCapacity` (limite de 30 fontes por base) permanecem inalterados.
    - 3 consultas representativas em `rankKnowledgeChunk` / `searchKnowledge` sobre base existente devolvem exatamente o mesmo ranqueamento.
- **Evolução / Aceite (DEPOIS — novo extrator preguiçoso por tipo):**
  - Novo módulo extrator (ex.: `src/lib/knowledge/extractors.ts` + `src/lib/knowledge/extractors.test.ts`):
    - **XLSX/CSV:** gera `## <Nome da Aba>` e linhas no formato `Coluna: valor; Coluna: valor`, preservando números inteiros/decimais, moedas (`R$ 1.500,00`) e unidades (`m²`) para busca lexical e semântica.
    - **PDF com texto (multipágina):** marca `Página 1`, `Página 2`, ... mantendo a ordem das páginas; trechos de páginas diferentes aparecem nos chunks e na busca.
    - **PDF escaneado / vazio (sem texto extraível):** rejeita com a mensagem exata `"Este PDF é uma imagem; envie a versão com texto ou um XLSX/markdown"` sem gravar fonte nem chunks no banco.
    - **DOCX:** extrai texto bruto preservando títulos em linhas próprias para o `parseAndChunkContent` criar `sections`.
    - **Lazy import:** bibliotecas de PDF/DOCX/XLSX são carregadas com `await import(...)` dentro da função de extração no servidor; verificar que `.next/static/chunks` não recebe essas bibliotecas.
    - **Uploader (`UniversalKnowledgeUploader.tsx`) + `actions.ts`:** `md`, `link` e imagem mantêm exatamente o caminho atual; erro de upload exibe mensagem amigável e não quebra a listagem.
    - **Build/Docker:** `npm run build` passa (conferir `serverExternalPackages` em `next.config.ts` se alguma lib exigir).

---

### P6 — Segurança: MFA, perfil Visualizador e auditoria
*Chave por workspace: `mfa_required_roles` (desligada por padrão). Máximo cuidado: toca login e RBAC.*

- **Estado Atual / Caracterização (ANTES de mudar):**
  - Alvo: `src/lib/crm/crm.test.ts` (ou novo `src/lib/crm/rbac-matrix.test.ts`) cobrindo `src/lib/crm/rbac.ts`, além de teste em `src/lib/crm/audit.ts` (`logAudit`, `maskSecrets`).
  - **Teste de tabela completa de `can()`:** gerar snapshot/matriz exaustiva de `can(profile, resource, action)` para todos os **7 perfis atuais** (`administrador`, `diretor`, `gestor`, `supervisor`, `coordenador`, `analista`, `atendente`) × **29 recursos** × **7 ações** (`A, C, R, U, D, P, E`). Qualquer alteração acidental em qualquer perfil atual falha imediatamente o teste.
  - Travar `normalizeProfile`, `wouldRemoveLastAdmin` e `maskSecrets`.
  - Travar comportamento de `src/proxy.ts` para rotas `/app/:path*` e `/login` quando `mfa_required_roles` está desligada e usuário não tem fator TOTP ativo.
- **Chave DESLIGADA (`mfa_required_roles = false`):**
  - Usuário sem fator MFA faz login em `/login` e entra em `/app` sem nenhum passo extra nem redirecionamento forçado.
  - Nenhum usuário existente é obrigado a cadastrar MFA.
- **Chave LIGADA / Aceite (`mfa_required_roles = true` ou usuário com TOTP ativo):**
  - Usuário que ativou TOTP (mesmo com chave desligada) tem etapa de verificação de código AAL2 no login antes de acessar `/app`; código inválido exibe erro amigável em pt-BR sem trancar sessão de outros usuários.
  - Com `mfa_required_roles` ligada: Administrador/Gestor sem TOTP é conduzido à ativação de MFA em Configurações, preservando o caminho documentado de recuperação de acesso do administrador.
  - **Perfil `visualizador`:**
    - `can("visualizador", resource, "R")` é `true` apenas para leitura permitida (sem segredos) e `false` para **todas** as ações de escrita/gestão (`A, C, U, D, P, E`) em todos os recursos — inclusive exportações (`exports`, `E`).
    - Server Action de escrita chamada com perfil `visualizador` é bloqueada por `assertCan` / RBAC.
    - Nenhuma alteração na matriz dos 7 perfis originais.
  - **Auditoria (`logAudit`):**
    - Login, falha de login, ativar/desativar MFA, mudança de perfil/usuário, conexão/desconexão de canal, alteração de agente e base, transferência de conversa e exportações gravam em `audit_logs` com `maskSecrets` aplicado (nunca grava tokens/senhas).
    - Se `admin().from("audit_logs").insert(...)` lançar erro, `logAudit` captura em `try/catch` e a ação principal (login, edição, transferência) **não** falha.
    - Tela de auditoria filtra corretamente por usuário, ação e intervalo de datas dentro do `workspace_id` ativo.

---

### P2 — Card automático no funil a cada conversa nova
*Chave por workspace: `auto_deal_from_conversation` (desligada por padrão, com escolha do funil).*

- **Chave DESLIGADA (Caracterização ANTES de mudar):**
  - Alvos: `src/lib/runtime/process-event.ts`, `src/lib/crm/automation-runner.ts`, `src/app/app/deals/actions.ts`.
  - Criar `src/lib/runtime/process-event.test.ts` (ou `src/lib/crm/auto-deal.test.ts`):
    - Ao receber primeira mensagem WhatsApp/Instagram em workspace com `auto_deal_from_conversation` desligada, contato e conversa são criados, mas **nenhum** registro em `deals` é inserido pelo novo fluxo.
    - Cadastro manual (`saveDeal` / criação manual de contato) dispara `runAutomations("contact_created", ...)` exatamente como hoje.
    - Tempo de resposta do endpoint webhook (`/api/webhooks/evolution`, `/api/webhooks/instagram`) não muda.
- **Chave LIGADA / Aceite:**
  - Primeira mensagem de contato novo (WhatsApp ou Instagram) em workspace com `auto_deal_from_conversation = true` cria 1 card na 1ª etapa do funil configurado (ou funil padrão do workspace se não especificado) com `source` = canal (`whatsapp` / `instagram`) e vínculo à conversa.
  - Segunda e terceira mensagens do mesmo contato **não** criam card duplicado.
  - Idempotência em corrida / automação pré-existente: se `runAutomations("contact_created")` já criou um negócio aberto (via ação `create_deal`) ou duas requisições concorrentes chegarem juntas, existe no máximo **1** negócio aberto para o contato.
  - Card no funil (`DealsBoard.tsx` / `DealEditor.tsx`) exibe canal de origem e link clicável para a conversa no `/app/inbox`.
  - Falha simulada na criação do card (ex.: erro de banco ou funil inexistente) é capturada em `try/catch` isolado e **não** impede a gravação da mensagem nem a resposta da IA ao lead.

---

### P3 — Controle bot e humano: pausa, `#off`/`#on` e opt-out (LGPD)
*Chaves por workspace: `bot_control_v2` (desligada) e `optout_lgpd` (desligada).*

- **Chave DESLIGADA (Caracterização ANTES de mudar):**
  - Alvos: `src/lib/runtime/process-event.ts` (bloco `fromMe` e `isEcho`, `conversation.status !== "bot"`), `src/lib/runtime/worker.ts` (`tick`), `src/app/app/actions.ts` (envio pela inbox).
  - Travar que:
    - Mensagem enviada pela inbox muda `conversations.status` para `"human"` e pausa o bot.
    - Mensagem `fromMe` no WhatsApp / `isEcho` no Instagram grava a mensagem (`direction: "out"`, `source: "agent"`) e mantém comportamento atual.
    - Com chaves desligadas, palavra `"SAIR"` ou `"#off"` vinda de contato/atendente segue o fluxo normal atual (sem opt-out LGPD nem pausa automática).
- **Chave LIGADA / Aceite (`bot_control_v2`):**
  - **Detecção de eco vs resposta humana pelo celular (teste crítico):**
    - Quando o bot envia mensagem via `waSendText` / `sendMessage`, o `mid` retornado é gravado em `messages` (`source: "bot"`). Ao chegar o webhook de eco com o mesmo `mid`, o detector reconhece que é **eco do bot** e **NÃO** pausa a conversa nem grava `bot_paused_until`.
    - Quando o atendente responde pelo celular (`fromMe: true`, `mid` inédito não pertencente a envio do bot), marca `status = "human"` e `bot_paused_until = agora + N horas` (configurável por workspace, padrão 12h).
    - Próxima mensagem do cliente enquanto `bot_paused_until > agora` não recebe resposta do bot.
  - **Job isolado de retomada no `worker.ts`:**
    - Conversas com `bot_paused_until <= agora` e sem mensagem humana recente voltam para `"bot"` com mensagem de sistema registrada.
    - Erro nesse job isolado (`try/catch`) não derruba os demais jobs nem o `tick()`.
  - **Comandos `#off` e `#on`:**
    - `#off` (pelo celular `fromMe` ou pela inbox) pausa o bot por tempo indeterminado (`bot_paused_until = null` ou sentinela/flag conforme design da Fase 2, status `"human"`). Pela inbox, não envia `"#off"` para o cliente.
    - `#on` devolve a conversa para `"bot"` e limpa a pausa. Pela inbox, não envia `"#on"` para o cliente.
    - Testes Vitest unitários para parsing de comandos (`#off`, `#on`, espaços, caixa alta/baixa) e para detecção de eco.
- **Chave LIGADA / Aceite (`optout_lgpd`):**
  - Palavras configuráveis (padrão `SAIR`, `PARAR`, `CANCELAR`, `"não quero mais receber"`):
    - **Positivos:** `"SAIR"`, `"sair"`, `"PARAR"`, `"Não quero mais receber mensagens"`.
    - **Falsos positivos (NÃO devem disparar opt-out):** `"quero sair do aluguel atual"`, `"preciso parar para pensar"`, `"posso cancelar a visita de amanhã?"`, `"não quero perder essa loja"`.
  - Ao confirmar opt-out válido: preenche `contacts.opted_out_at`, cria registro em `privacy_requests`, envia **exatamente UMA** confirmação ao contato, bloqueia futuras respostas do bot, automações e follow-ups para aquele contato, e exibe selo `"Saiu (LGPD)"` na inbox.
  - Nova mensagem espontânea do contato após opt-out reabre **somente** para atendimento humano (bot não responde).

---

### P4 — Agrupamento de mensagens e transcrição de áudio
*Pré-requisito: P3 aplicado. Chaves por workspace: `message_batching` e `audio_transcription` (desligadas).*

- **Chaves DESLIGADAS (Caracterização ANTES de mudar):**
  - Alvos: `src/lib/runtime/process-event.ts`, `src/lib/runtime/jobs.ts`, `src/lib/runtime/worker.ts`, `src/lib/whatsapp/evolution-webhook.ts`, `src/lib/ai/client.ts`.
  - Travar que:
    - Cada mensagem de texto recebida gera resposta imediata no `processWaEvent` sem esperar janela de agrupamento.
    - Mensagem de áudio (`m.audioMessage`) vira `text: "[áudio]"` em `extractContent` (`evolution-webhook.test.ts` — estender com caso de `audioMessage`).
    - O registro de tokens (`recordAiTokenUsage`) não sofre chamadas extras.
- **Chave LIGADA / Aceite (`message_batching`):**
  - Enfileira job `ai_reply` por conversa com `run_at = agora + N s` (padrão 8s) e chave de deduplicação por conversa (nunca 2 jobs `ai_reply` pendentes para a mesma conversa).
  - **Teste de junção:** 3 mensagens enviadas dentro de 5 segundos (`"oi"`, `"tudo bem?"`, `"qual o valor?"`) são concatenadas em ordem cronológica desde a última resposta do bot e geram **UMA** única chamada ao agente/orquestrador e **UMA** resposta.
  - **Teste de reagendamento com teto:** se nova mensagem chegar antes da execução do job, reagenda `run_at`, respeitando o **teto máximo de 30s** desde a primeira mensagem do lote.
  - **Respeito ao P3:** se durante a janela de espera a conversa entrar em pausa (`#off`, resposta humana, `bot_paused_until`) ou `opted_out_at`, o job `ai_reply` cancela o envio do bot.
  - **Fallback de segurança:** se o enqueue ou o job de batching falhar, o caminho imediato (ou retry) garante que o lead não fique sem resposta; job de IA lento respeita timeout para não travar o worker.
- **Chave LIGADA / Aceite (`audio_transcription`):**
  - Ao receber áudio na Evolution API: baixa a mídia, chama o provedor de transcrição (ex.: Whisper) com import/cliente isolado, grava a transcrição na mensagem e passa o texto transcrito ao fluxo/agente (e ao batching, se também ligado).
  - **Falha da transcrição:** se o download ou a API de transcrição falhar/der timeout, envia pedido amigável ao lead para escrever em texto e **não** gera erro 500 no webhook/worker.

---

### P5 — Agente de IA no Instagram
*Pré-requisitos: P3 e P4 aplicados. Chave por workspace: `instagram_ai_agent` (desligada).*

- **Chave DESLIGADA (Caracterização ANTES de mudar):**
  - Alvos: `src/lib/runtime/process-event.ts` (`processEvent` e `handleComment`), `src/lib/ai/agent-service.ts` (`findActiveAgentForChannel`), `src/lib/instagram/api.ts`.
  - Escrever testes de caracterização travando:
    - Fluxo completo de DM no `processEvent`: botão/postback → `waiting` session → `story_mention` → `story_reply` → `dm_keyword` → `default_reply` → fim (sem chamar LLM quando chave está desligada).
    - Comentários (`handleComment`): `comment_keyword` → `comment_replies` (1 por comentário) → `publicReply` + `startFlow`.
    - Fluxo do WhatsApp (`processWaEvent`) permanece 100% intocado e passando nos testes de caracterização.
- **Chave LIGADA / Aceite (`instagram_ai_agent`):**
  - **Prioridade preservada:** se a DM casar com postback, sessão aguardando, `story_mention`, `story_reply` ou `dm_keyword`, o fluxo existente responde **primeiro** e o agente de IA **não** é chamado.
  - **Agente ativo:** quando nenhum fluxo/gatilho responder, busca agente para o canal `"instagram"` via `findActiveAgentForChannel(workspaceId, "instagram", ...)` e gera resposta usando a base de conhecimento.
  - **Regras da Meta respeitadas:**
    - Janela de 24h (`window_expires_at`): fora da janela, não envia DM de agente (aborta silenciosamente).
    - Limite de 1000 caracteres por mensagem do Instagram (divide ou trunca de forma limpa sem estourar erro da Graph API).
    - Envio de imagens (`[[SEND_IMAGE:...]]`) funciona com a API do Instagram após remover tags ocultas.
  - **Integração com P3 e P4:** pausa humana pela inbox (`status !== "bot"`), `#off`/`#on`, opt-out LGPD e agrupamento de mensagens (se ligados) também funcionam no Instagram.
  - **Comentários:** permanecem exatamente como hoje (nunca disparam agente de IA no comentário público).

---

## 4. Testes de Isolamento Multiempresa (Obrigatório em Todas as Fases)

1. **Isolamento de Feature Flags por Workspace:**
   - Workspace `ws-a` com `{ auto_deal_from_conversation: true, bot_control_v2: true, optout_lgpd: true, message_batching: true, audio_transcription: true, instagram_ai_agent: true, mfa_required_roles: true }` vs Workspace `ws-b` com `{}` (todas desligadas):
   - Testar no mesmo processo (inclusive com cache de settings em memória `wsSettingsCache`) que `ws-b` **nunca** herda flags de `ws-a`.
   - Testar que workspace recém-criado (`settings = {}` ou `null`) inicia com **todas** as novas chaves desligadas (`false`).

2. **Isolamento de Banco e RLS:**
   - Toda tabela nova criada nas migrations deve conter:
     - `workspace_id uuid not null references public.workspaces(id) on delete cascade`
     - `alter table public.<tabela> enable row level security;`
     - Policy usando `public.is_member(workspace_id)` (mesmo padrão de `0001_init.sql` / `0010_crm_omnichannel.sql` / `0017_cms_plataforma_unificada.sql`).
   - Teste de consulta cruzada: membro apenas de `ws-a` não lê nem altera registros (`deals`, `audit_logs`, `privacy_requests`, `jobs`, tabelas novas) de `ws-b`.

3. **Guarda Automatizado Antirregressão Multiempresa (Grep em Vitest):**
   - Criar `src/lib/company/multi-company-guard.test.ts` rodando dentro de `npm test`:
   - Procura `villamar`, `mendes` (case-insensitive) e UUIDs hardcoded em todos os arquivos de `src/` e `supabase/migrations/`, **excluindo apenas**:
     - `docs/`, `scripts/seed*`, `*.test.ts`
     - Uma **allowlist fechada e imutável** dos 18 arquivos de produção legados já existentes na baseline (`37b30ab`) onde essas referências existem hoje (e que não podem receber novas ocorrências):
       - `src/app/app/admin/page.tsx`, `src/app/app/admin/kickoff/page.tsx`, `src/app/app/company/actions.ts`, `src/app/kickoff/actions.ts`, `src/app/kickoff/KickoffFormClient.tsx`, `src/app/kickoff/page.tsx`, `src/components/admin/KickoffResponsesViewer.tsx`, `src/components/cms/CmsOverviewClient.tsx`, `src/components/company/CompanyAdminManager.tsx`, `src/components/company/GroupsAndProfileTabs.tsx`, `src/components/company/WorkspaceHubClient.tsx`, `src/components/crm/DealsBoard.tsx`, `src/components/crm/ProductsManager.tsx`, `src/components/knowledge/KnowledgeImageUploader.tsx`, `src/components/queues/QueuesManager.tsx`, `src/lib/cms/intent.ts`, `src/lib/help/page-help.ts`, `src/lib/kickoff/villamar-questions.ts`.
   - Qualquer arquivo **novo** em `src/` ou `supabase/migrations/` que contenha `villamar` ou `mendes` **faz `npm test` falhar imediatamente**.

---

## 5. Testes de Performance, Latência e Custo

| Área | Requisito | Como Testar / Verificar |
|---|---|---|
| **Webhooks sem latência síncrona** | `POST /api/webhooks/evolution`, `POST /api/webhooks/instagram` e `POST /api/webhooks/whatsapp` respondem `200` logo após `upsert` em `webhook_events`; P2 (card), P3 (pausa/opt-out), P4 (batching/áudio) e P5 (agente IG) rodam dentro de `after()` ou em `jobs`. | Teste de unidade/handler verificando que `POST` retorna antes de chamadas LLM/Whisper/Deals e que o trabalho pesado é delegado para `after()` / `enqueue()`. |
| **Imports pesados preguiçosos** | Libs de parsing (PDF/DOCX/XLSX no P1) e transcrição (P4) carregam via `await import(...)` apenas quando chamadas no servidor. | Inspeção de bundle: `npm run build` não inclui essas libs em `.next/static/chunks/`; medição de `.next/static` comparada ao baseline (`2297.4 KB`). |
| **Consultas com índice** | Queries novas em `jobs` (claim com `run_at` e chave de deduplicação), `conversations` (`bot_paused_until`), `deals` (`contact_id`, status aberto), `audit_logs` (`workspace_id, created_at desc`) e heartbeat devem usar índice. | Revisão das migrations: `create index if not exists`; para tabelas grandes (`messages`, `conversations`), se houver índice novo, arquivo separado com `CREATE INDEX CONCURRENTLY`. |
| **Custo de tokens com chaves desligadas** | Com `message_batching`, `instagram_ai_agent` e futuras flags desligadas, o número de chamadas a `callLlmWithUsage` / `generateReply` e o tamanho de `systemPrompt` são idênticos ao baseline. | Teste Vitest com spy em `generateReply` / `callLlmWithUsage`: zero chamadas extras e `systemPrompt` byte-a-byte equivalente com flags desligadas. |
| **Custo de IA com P4 ligado** | 3 mensagens seguidas em 5s geram **1** chamada ao LLM (redução de ~66% no cenário de rajada) em vez de 3 chamadas. | Teste Vitest verificando `expect(generateReplySpy).toHaveBeenCalledTimes(1)` para 3 mensagens agrupadas. |

---

## 6. Roteiro de Homologação Manual (Pós-Deploy em Homologação)

> **Pré-condição:** Usar **exclusivamente** um workspace e contatos de **TESTE** (nunca leads ou conversas reais). Aplicar migrations primeiro em homologação com backup/rollback à mão.

1. **P17 (Saúde e Worker):**
   - Acessar `GET /api/health` → confirmar `ok: true`, campos originais presentes e heartbeat recente do worker.
   - Parar o container/processo do worker em homologação → confirmar que o alerta/detecção dispara dentro da janela esperada (≤ 5 min) sem derrubar a aplicação web.
2. **P1 (Base de Conhecimento):**
   - Criar/abrir uma base de teste em `/app/knowledge`.
   - Subir um **XLSX** de exemplo (com abas e colunas numéricas/valores) e perguntar no simulador/WhatsApp de teste um valor específico → confirmar resposta exata.
   - Subir um **PDF com texto multipágina** → perguntar um dado da página 1 e outro da última página → confirmar recuperação.
   - Subir um **PDF escaneado** (só imagem) → confirmar recusa com a mensagem `"Este PDF é uma imagem; envie a versão com texto ou um XLSX/markdown"`.
   - Subir um `.md` e um link → confirmar que continuam funcionando exatamente como antes.
3. **P6 (MFA, Visualizador e Auditoria):**
   - Com `mfa_required_roles` desligada, logar com usuário sem MFA → entra direto sem mudança.
   - Em `/app/settings` (ou segurança do usuário de teste), ativar TOTP com app autenticador → sair e logar novamente → confirmar pedido do código TOTP.
   - Criar usuário de teste com perfil **Visualizador** → tentar criar/editar contato, negócio e exportar → confirmar bloqueio visual e no servidor.
   - Abrir trilha de auditoria e filtrar por usuário, ação e data → confirmar registros de login, falha de login, MFA, alteração de perfil e transferência.
4. **P2 (Card Automático no Funil):**
   - Com `auto_deal_from_conversation` **desligada**: enviar mensagem de número de teste novo → confirmar que conversa abre, mas **não** cria card.
   - Ligar `auto_deal_from_conversation` no workspace de teste escolhendo o funil → enviar 1ª mensagem de número de teste novo → confirmar 1 card na 1ª etapa com origem `whatsapp` e link para a conversa.
   - Enviar mais 2 mensagens do mesmo número → confirmar que continua existindo apenas 1 card.
5. **P3 (Pausa, `#off`/`#on` e Opt-out LGPD):**
   - Com `bot_control_v2` ligada: deixar o bot responder (confirmar que o eco do bot **não** pausa).
   - Responder pelo celular do número conectado → enviar nova mensagem do contato de teste → confirmar que o bot **não** responde.
   - Testar `#off` e `#on` pela inbox (confirmar que `#off`/`#on` não são enviados ao cliente) e pelo celular.
   - Com `optout_lgpd` ligada: enviar `"quero sair do aluguel"` (falso positivo: bot continua normal). Depois enviar `"SAIR"` → confirmar 1 mensagem de confirmação, selo `"Saiu (LGPD)"` na inbox e silêncio do bot/automações.
6. **P4 (Agrupamento e Áudio):**
   - Com `message_batching` ligada: enviar 3 mensagens curtas em 4 segundos (`"oi"`, `"tudo bem"`, `"qual o horário?"`) → confirmar recebimento de 1 resposta única consolidada em ~10s.
   - Com `audio_transcription` ligada: enviar áudio de teste com pergunta clara → confirmar transcrição gravada e resposta coerente.
7. **P5 (Agente de IA no Instagram):**
   - Com `instagram_ai_agent` ligada: enviar DM com palavra-chave de fluxo existente → confirmar que o fluxo responde primeiro.
   - Enviar DM aberta sem gatilho → confirmar resposta do agente do canal `instagram` dentro da janela de 24h e limite de 1000 caracteres.
   - Responder pela inbox → confirmar pausa do bot no Instagram.

---

## 7. Checklist do Verificador por Fase

Ao concluir cada pacote (antes de aprovar a entrega), o verificador deve confirmar **todos** os itens:

- [ ] **Aditivo puro:** nenhum arquivo, função, rota, tabela, coluna, tipo ou assinatura existente foi renomeado, movido, apagado ou refatorado fora do ponto de extensão mínimo.
- [ ] **Chave por espaço:** todo comportamento novo em fluxo existente está protegido por flag em `workspaces.settings`, **desligada** por padrão, com helper único.
- [ ] **Caracterização antes da mudança:** testes de caracterização travando o comportamento atual foram escritos e rodados antes da alteração do fluxo.
- [ ] **Falha isolada:** todo código novo dentro de fluxo existente (`webhook`, `processEvent`, `processWaEvent`, `tick`, `login`, `actions`) está dentro de `try/catch` isolado e nunca derruba o fluxo atual.
- [ ] **Migrations seguras:** apenas `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS` (nullable ou default seguro), `CREATE INDEX IF NOT EXISTS` (ou `CONCURRENTLY` em arquivo separado para tabelas grandes), RLS ligada com `public.is_member(workspace_id)`, arquivo `.rollback.sql` criado e **nenhuma** migration executada em produção pelo agente.
- [ ] **Isolamento multiempresa:** zero menções a empresas específicas fora de docs/seeds/allowlist legada; nenhum ID fixo; testes cobrindo 2 workspaces isolados (`ws-a` vs `ws-b`).
- [ ] **Segredos protegidos:** nenhum segredo em código, testes ou logs; variáveis novas apenas no `.env.example`, sem valor e opcionais.
- [ ] **UX/UI e idioma:** interface 100% em pt-BR, respeitando os componentes e layout padrão de `/app`, com estados de vazio, carregamento e erro amigável.
- [ ] **Portão de qualidade verde:** `tsc --noEmit` (`0`), `npm test` (`100%`), `npm run build` (`0`), orçamento de bundle respeitado e smoke Playwright verde.
