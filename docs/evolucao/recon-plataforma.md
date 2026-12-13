# Relatório de Reconhecimento — Plataforma (P1, P6, P17), Auditoria Multiempresa e Padrões UX/UI

> **Fase:** 0 (Somente Leitura) · **Branch:** `evolucao/integracao` · **Base commit:** `37b30aba`  
> **Escopo:** P1 (Base de conhecimento PDF/DOCX/XLSX), P6 (MFA, perfil Visualizador e Auditoria), P17 (Operação, Health, Heartbeat e Homologação), Auditoria Multiempresa e Padrões de UX/UI & Navegação.  
> **Próxima migration livre:** `0023` (última existente: `0022_company_domain_ownership.sql`).

---

## Parte 1 — Pacote P1: Leitura de PDF, DOCX e XLSX na Base de Conhecimento

### 1.1 O que já existe, funciona e NÃO será tocado
- **Limites e arquivamento** (`src/lib/knowledge/limits.ts:3-20`, `src/lib/cms/embeddings.ts:6-7`):
  - `MAX_KNOWLEDGE_FILE_BYTES = 5 * 1024 * 1024` (5 MB por arquivo no uploader).
  - `MAX_DOCS_PER_KNOWLEDGE_BASE = 30` (30 fontes por base, também imposto no banco pelo trigger `trg_knowledge_documents_limit` → `enforce_knowledge_documents_limit()` em `supabase/migrations/0017_cms_plataforma_unificada.sql:281-299`).
  - `KNOWLEDGE_RESTORE_DAYS = 30` (`knowledgeArchiveCutoff`, `daysLeftToRestore`), com purga automática no worker (`src/lib/runtime/worker.ts:114-132`).
- **Chunking e fatiamento** (`src/lib/knowledge/parser.ts:32-206`):
  - `splitTextIntoUploadParts(rawText, maxChars = 240_000)` para envio fatiado sem estourar payload HTTP 413 (`uploadKnowledgeDocumentPartAction` em `src/app/app/knowledge/actions.ts:237-366`).
  - `parseAndChunkContent(title, sourceType, rawContent, extraMeta)` limpa `\u0000`, agrupa seções por headings `#` ou linhas `< 60` chars terminadas em `:`, cria `content_json` (com `storeInlineContent = clean.length <= 150_000`) e gera `chunks` de 800–1200 caracteres (hard-split seguro para tabelas sem pontuação).
- **Embeddings e persistência** (`src/lib/cms/embeddings.ts:13-241`):
  - `insertKnowledgeChunksOptimized` grava `knowledge_chunks` com `hash_conteudo` (SHA-256), `perguntas_tipicas`, `tags` e `embedding` (`vector(768)` via Gemini `text-embedding-004` ou OpenAI `text-embedding-3-small`, máx. 30 chunks síncronos em orçamento de 4s; fallback silencioso para busca lexical se sem chave/timeout ou se `skipEmbeddings` estiver ligado).
- **Busca lexical e híbrida** (`src/lib/knowledge/search.ts:16-270`, alterado no commit `37b30aba`, e `src/lib/cms/orchestrator.ts:315-360`):
  - `extractKnowledgeSearchTerms` e `rankKnowledgeChunk` (commit `37b30aba`) removem stopwords de pergunta preservando frase contínua (ex.: `"luz da lua"`), aplicam RPC `search_knowledge` (tsvector português), busca prioritária `ilike` por frase (`rank: 5`), fallback `ilike` por termos (`rank: 0.5`), documentos/imagens recentes, e ordenam por relevância lexical (`scoreB - scoreA >= 1`) com desempate por `doc_updated_at`.
  - No CMS (`src/lib/cms/orchestrator.ts:328-357`), `search_knowledge_hybrid` (migration `0017`) é combinada com `searchKnowledge`.
- **Fluxos que funcionam hoje**: Markdown (`.md`), texto (`.txt`), JSON, links (`url` via `crawlWebsiteRecursive` em `src/lib/knowledge/actions.ts:151-175`) e imagens (`uploadKnowledgeImageAction` em `src/app/app/knowledge/actions.ts:727-810`).
- **Configuração de runtime/build** (`next.config.ts:5-12`, `Dockerfile:2-34`):
  - `experimental.serverActions.bodySizeLimit: "15mb"` e `output: "standalone"`.
  - Imagem Docker baseada em `node:22-alpine` (sem Python, Poppler ou LibreOffice).

### 1.2 O que existe parcialmente e será estendido
- **Detecção de tipo** (`src/lib/knowledge/parser.ts:18-26`): `detectDocumentSourceType` já retorna `"pdf" | "docx" | "xlsx" | "csv" | "md" | "txt"`, e o schema `knowledge_documents.source_type` (`0009_knowledge_images_and_edit.sql:11`) já aceita `'pdf'`, `'docx'`, `'xlsx'`, `'csv'`.
- **Uploader no navegador** (`src/components/knowledge/UniversalKnowledgeUploader.tsx:55-99`):
  - **Problema real confirmado:** apenas `.txt|.md|.csv|.json` chamam `reader.readAsText(file)` (linha 85). Para `.pdf`, `.docx`, `.doc`, `.xlsx`, `.xls`, o componente **nunca envia o arquivo binário ao servidor**: apenas grava um `textPreview` genérico (`"Documento: ${file.name} - Tamanho: ... Indexado para consulta da IA."`, linha 95)!
  - Além disso, `.csv` hoje entra como texto cru sem normalização `"## Aba"` / `"Coluna: valor; ..."`.
- **Server Action de ingestão** (`src/app/app/knowledge/actions.ts:130-230`): `importKnowledgeItemAction` hoje só recebe `content?: string` (texto já extraído no cliente) e `url?: string`. Não recebe `FormData`/binário/base64 para extrair no servidor em Node.

### 1.3 O que não existe e será criado
- **Dependências de parsing em Node (JS puro):** `package.json:16-36` **não** possui nenhuma lib de leitura de PDF, DOCX ou XLSX (`pdf-parse`/`unpdf`, `mammoth`, `xlsx`/`exceljs` não estão instaladas). Há apenas `parseCsv` em `src/lib/crm/import.ts:31` (para CSV tabular).
- **Módulo servidor de extração por tipo** (ex.: `src/lib/knowledge/extractors.ts`):
  - PDF (JS puro, importação dinâmica preguiçosa, marcação `"Página N"` por página preservando ordem; recusa PDF escaneado/vazio com a mensagem exata: `"Este PDF é uma imagem; envie a versão com texto ou um XLSX/markdown"`).
  - DOCX (JS puro, texto com títulos em linhas próprias).
  - XLSX/XLS/CSV (cada aba como `"## <Nome da Aba>"` e cada linha não vazia como `"Coluna: valor; Coluna: valor"`, preservando números e unidades sem arredondar/perder casas).
- **Ação ou endpoint de upload binário** (ex.: `importKnowledgeFileAction(formData: FormData)` em `src/app/app/knowledge/actions.ts` ou rota `POST` autenticada) respeitando `MAX_KNOWLEDGE_FILE_BYTES` (5 MB) e `bodySizeLimit: "15mb"`.
- *(Opcional se simples)* Botão "Reprocessar" por item na listagem (`KnowledgeDocumentList.tsx`), **sem** reprocessar fontes antigas automaticamente (nota: fontes antigas binárias não têm o arquivo salvo no Storage, apenas `content_json` com o texto genérico).
- **Testes Vitest** para extração de planilha (`## Aba` / `Coluna: valor`) e recusa de PDF vazio/escaneado.

### 1.4 Pontos de extensão mínimos
- `src/components/knowledge/UniversalKnowledgeUploader.tsx:67-99` e `106-245`: para arquivos binários (`pdf`, `docx`, `xlsx`, `xls`) — e `.csv` — enviar o `File` (via `FormData` para nova Server Action) em vez de gerar o texto genérico da linha 95; manter exatamente o fluxo atual para `.md`/`.txt`/`.json` (inclusive upload fatiado > 240 KB) e links.
- `src/app/app/knowledge/actions.ts:130` (nova action aditiva ao lado de `importKnowledgeItemAction`): receber `FormData` (`baseId`, `file`), validar capacidade com `assertKnowledgeBaseCapacity`, chamar o novo extrator + `parseAndChunkContent` + `insertKnowledgeChunksOptimized` (gerando `hash_conteudo` e `embedding` idênticos aos demais tipos).
- `next.config.ts:3-12`: se a lib escolhida para PDF (ex.: `pdf-parse`/`pdfjs-dist`) usar `require` dinâmico ou workers em Node, adicionar em `serverExternalPackages` (suportado nativamente no Next 16 segundo `node_modules/next/dist/docs/app/api-reference/config/next-config-js/serverExternalPackages.md:10-14`) para garantir funcionamento no bundle `output: "standalone"` do `Dockerfile`.

### 1.5 Riscos de regressão e testes que cobrem
| Risco | Impacto | Cobertura existente |
|---|---|---|
| Quebra de chunking/upload fatiado de `.md`/`.txt` grandes | Alto | `src/lib/knowledge/knowledge.test.ts:12-49` (`parseAndChunkContent`, `splitTextIntoUploadParts`, `detectDocumentSourceType`) |
| Quebra da busca lexical recente (`rankKnowledgeChunk`) | Alto | `src/lib/knowledge/knowledge.test.ts:61-75` |
| Estouro do limite de 30 fontes ou prazo de 30 dias | Médio | `src/lib/knowledge/knowledge.test.ts:51-59` + trigger SQL `trg_knowledge_documents_limit` |
| Quebra do build `next build` / `standalone` no Docker Alpine por dependência nativa/canvas/worker | Alto | Sem teste automatizado hoje; exige validação explícita de `npm run build` + `serverExternalPackages` se aplicável |
| `.doc` legado (binário OLE2) enviado pelo `accept=".doc"` (`UniversalKnowledgeUploader.tsx:326`) | Médio | Nenhuma; libs de DOCX modernas (ex. `mammoth`) leem apenas `.docx` (OOXML) — precisa retornar erro amigável orientando salvar como `.docx` ou `.pdf` |

### 1.6 Dúvidas
1. Existem fontes reais de PDF/DOCX/XLSX gravadas hoje no banco de produção? *(Não foi possível consultar o banco ao vivo por ausência de MCP Supabase ativo nesta sessão; pelo código atual de `UniversalKnowledgeUploader.tsx:88-97`, qualquer PDF/DOCX/XLSX enviado antes desta evolução terá gravado apenas a frase genérica `"Documento: <nome> - Tamanho: <N> KB. Indexado para consulta da IA."` e não será reprocessado automaticamente.)*
2. Como o arquivo binário original de PDF/DOCX/XLSX não é persistido no Supabase Storage hoje (apenas imagens usam o bucket `knowledge-media` em `actions.ts:757`), um eventual botão "Reprocessar" só faria sentido se passarmos a guardar o binário original ou re-submeter o arquivo — deseja guardar o binário no Storage para novos uploads ou manter apenas extração + re-envio?

---

## Parte 2 — Pacote P6: Segurança — MFA, Perfil Visualizador e Auditoria

### 2.1 O que já existe, funciona e NÃO será tocado
- **Autenticação e sessão** (`src/lib/supabase/server.ts:48-268`, `src/app/login/page.tsx:9-250`, `src/app/auth/callback/route.ts:5-13`):
  - Login por e-mail/senha (`signInWithPassword`), cadastro (`signUp`) e Google OAuth (`signInWithOAuth` → `/auth/callback` com `exchangeCodeForSession`).
  - `getSessionContext` (`server.ts:48`) valida token com `supabase.auth.getUser()` (com cache em memória SHA-256 até 60s), resolve empresa ativa via cookie `ACTIVE_COMPANY_COOKIE` (`nx_active_company`), carrega `workspace_members` + `workspaces` (cache TTL 60s) e auto-provisiona workspace trial se usuário não tiver membro.
- **Proxy de proteção de rota** (`src/proxy.ts:5-56`):
  - Next.js 16 usa `src/proxy.ts` (`matcher: ["/app/:path*", "/login"]`) — leitura local do cookie de sessão (`getSession()`) com refresh apenas quando falta `< 60s` para expirar; redireciona anônimos em `/app/*` para `/login?next=...` e logados em `/login` para `/app`.
- **RBAC base** (`src/lib/crm/rbac.ts:8-217`, `src/lib/crm/context.ts:22-76`):
  - `PROFILES` possui 7 perfis: `administrador`, `diretor`, `gestor`, `supervisor`, `coordenador`, `analista`, `atendente`.
  - O perfil é salvo na coluna `workspace_members.access_profile` como **`text not null default 'administrador'`** (`supabase/migrations/0010_crm_omnichannel.sql:66`) — **sem enum e sem check constraint**, apenas texto livre! Há também tabela `access_profiles` (`0010:78-91`) e colunas CMS `cms_papel` (com check constraint `('admin_geral', 'gestor_unidade', 'editor_conteudo')` em `0017:17`) e `empreendimentos_permitidos uuid[]`.
  - `wouldRemoveLastAdmin` (`rbac.ts:202-217`) impede remover/rebaixar o último administrador ativo.
  - `getCrmContext` (`context.ts:22-49`) já trata `isReadOnlyGroupViewer` (quando acesso vem de grupo em modo leitura `group_readonly`, bloqueia qualquer `action !== "R"` em `ctx.can()` e `assertCan()`).
- **Trilha de auditoria existente** (`src/lib/crm/audit.ts:6-53`, `supabase/migrations/0010_crm_omnichannel.sql:469-484`):
  - Tabela `audit_logs` com RLS habilitado e índice `idx_audit_ws (workspace_id, created_at desc)`.
  - `logAudit(workspaceId, entry)` já envolve o insert em `try/catch` (nunca derruba a operação) e aplica `maskSecrets()` recursivo para chaves sensíveis (`token|secret|password|senha|api_key|apikey|access_token_enc|refresh_token`).
  - UI atual de auditoria existe dentro de `CompanyAdminManager.tsx:1211-1232` (aba "Governança" em `/app/company`) com busca textual simples (`auditSearch`) limitada aos 100 registros mais recentes (`src/app/app/company/page.tsx:56-61`), e card resumido (8 itens) em `/app/reports` (`src/app/app/reports/page.tsx:81-85`).

### 2.2 O que existe parcialmente e será estendido
- **MFA (Supabase Auth TOTP):**
  - A versão instalada do `@supabase/auth-js` (via `@supabase/supabase-js ^2.118.0`) **possui** a API nativa completa (`supabase.auth.mfa.enroll`, `challenge`, `verify`, `listFactors`, `unenroll`, `getAuthenticatorAssuranceLevel`, `recoveryCodes` — verificado em `node_modules/@supabase/auth-js/dist/main/lib/types.d.ts:1104-1411`).
  - **Porém, no código da aplicação não há nenhum uso de MFA ainda** (`0` ocorrências de `mfa.` ou `aal` em `src/`). E `src/proxy.ts` só verifica existência de sessão (`!!session?.user`), sem verificar `aal2` quando usuário possui fator TOTP verificado.
- **Inventário completo dos usos de `can()`, `assertCan()`, `isAdminUser()` e `assertAdminForDelete()` (~59+ pontos):**
  - **RBAC core e layout (5):** `src/lib/crm/rbac.ts:158,176`; `src/lib/crm/context.ts:46,53,58,67,73`; `src/app/app/layout.tsx:91` (filtra sidebar/mobile nav por `can(profile, i.resource, "R") || can(profile, i.resource, "C")`).
  - **Páginas / UI props (14):**
    - `src/app/app/automations/page.tsx:28-29` (`canEdit`, `canPublish`)
    - `src/app/app/company/page.tsx:83-84` (`canManageCompany`, `canManageUsers`)
    - `src/app/app/crm/companies/page.tsx:24,25,104` (`U`, `D`, `C`)
    - `src/app/app/crm/products/page.tsx:27,148,149` (`U`, `C`, `D`)
    - `src/app/app/deals/pipelines/page.tsx:33` (`pipelines U`)
    - `src/app/app/deals/page.tsx:62,79` (`pipelines U`, `deals C`)
    - `src/app/app/imports/page.tsx:70-71` (`imports C`, `D`)
    - `src/app/app/lead-intelligence/page.tsx:78-79` (`U`, `P`)
    - `src/app/app/queues/page.tsx:65-66` (`tickets U || company_profile U`, `isAdminUser`)
    - `src/app/app/tickets/page.tsx:83` (`tickets C`)
    - `src/app/app/wizard/page.tsx:188` (`company_profile U`)
    - `src/app/app/contacts/page.tsx:45` (`isAdminUser`)
    - `src/app/app/inbox/page.tsx:43` (`isAdminUser`)
  - **Server Actions protegidas hoje (52 chamadas `assertCan`/`assertAdminForDelete`/`isAdminUser`):**
    - `src/app/app/automations/actions.ts:31,32,71,84,97` (5)
    - `src/app/app/company/actions.ts:31,84,116,148,174,175,187,188,246,316,342,423,459,520,548,565,589` (17)
    - `src/app/app/contacts/actions.ts:161,169,185,205,214,241,252,288` (8)
    - `src/app/app/crm/actions.ts:43,157,217,321,322,370,407,424,425,449,498` (11)
    - `src/app/app/deals/actions.ts:38,112,125,173,189,215,249` (7)
    - `src/app/app/imports/actions.ts:40,316,364` (3)
    - `src/app/app/inbox/context-actions.ts:114,134,199,234` (4 — **nota:** `quickDealFromInbox` na linha 87 **não** chama `assertCan(ctx, "deals", "C")`)
    - `src/app/app/lead-intelligence/actions.ts:25,64,110,135` (4)
    - `src/app/app/queues/actions.ts:37,111,112` (3)
    - `src/app/app/settings/routing-actions.ts:18` (1)
    - `src/app/app/tickets/actions.ts:30,32,52,111,118,160,184,222` (8)
    - `src/app/app/wizard/actions.ts:32` (1)
  - **Testes RBAC (7 chamadas):** `src/lib/crm/crm.test.ts:45-49,335,339`.
  - **LACUNA CRÍTICA para o perfil `visualizador`:** as seguintes Server Actions usam apenas `requireSession()` (ou `getCmsSessionContext()`) e **NÃO** verificam `assertCan`:
    - `src/app/app/actions.ts` (`createFlow`, `saveFlow`, `publishFlow`, `setFlowStatus`, `deleteFlow`, `setConversationStatus`, `sendAgentMessage`, `updateContactTags`, `disconnectAccount`, `saveWhatsAppAccount`, `disconnectWhatsAppAccount`, `deleteWhatsAppAccount`)
    - `src/app/app/agents/actions.ts` (todas as mutações de agentes)
    - `src/app/app/knowledge/actions.ts` (todas as mutações de bases/fontes)
    - `src/app/app/templates/actions.ts` (`saveMessageTemplateAction`, `deleteMessageTemplateAction`, `seedStarterTemplatesAction`)
    - `src/app/app/connections/actions.ts`, `src/app/app/connections/whatsapp-actions.ts`, `src/app/app/settings/evolution-actions.ts`
    - `src/app/app/cms/actions.ts` (usa `getCmsSessionContext` em `src/lib/cms/permissions.ts:52-64` que mapeia perfis desconhecidos/visualizador para `editor_conteudo` — precisa respeitar perfil somente leitura!)
    - Exportações client-side em `src/components/crm/CompaniesManager.tsx:179` e `src/components/tickets/TicketsManager.tsx:182` não verificam permissão `"E"` nem gravam auditoria.
- **Cobertura atual vs. exigida de `logAudit`:**
  - Hoje existe em `company/actions.ts`, `deals/actions.ts`, `automations/actions.ts`, `queues/actions.ts`, `imports/actions.ts` (parcial), `tickets-server.ts`, `ai/usage.ts`.
  - **Faltam chamadas `logAudit` exigidas pelo P6:** login e falha de login; ativar e desativar MFA; mudança de perfil ou usuário (parcial em `updateMemberAccess`, falta em convites/remoção/alteração via `multi-company-actions.ts`); conexão e desconexão de canal (Instagram, WhatsApp Cloud, Evolution, Agenda); alteração de agente e base de conhecimento; transferência de conversa (`updateConversationRouting` em `inbox/context-actions.ts:126`); exportações client-side (`CompaniesManager`, `TicketsManager`).

### 2.3 O que não existe e será criado
- **Fluxo MFA TOTP (Supabase Auth):**
  - Tela de ativação/desativação com QR Code + códigos de recuperação (ou procedimento documentado de recuperação) em Configurações/Perfil do Usuário.
  - Etapa de verificação de código TOTP (6 dígitos) após login por senha ou retorno de OAuth (`/auth/callback`) **somente** quando o usuário possuir fator `verified` ativo (`nextLevel === "aal2"` e `currentLevel === "aal1"`), protegida em `src/proxy.ts` ou rota dedicada `/login/mfa` (ou estado em `/login`), sem afetar quem não ativou MFA.
  - Chave por workspace `mfa_required_roles` (desligada por padrão): quando ligada, redireciona Administradores/Gestores sem fator verificado para ativação guiada.
- **Perfil `"visualizador"`** em `PROFILES` e matriz `M` (`src/lib/crm/rbac.ts`): somente leitura (`R`) em recursos operacionais (sem `C`, `U`, `D`, `P`, `E`, e sem `security`/`audit`/`brand` ou segredos); sem alterar nenhum dos 7 perfis existentes.
- **Tela/filtros avançados de Auditoria:** filtro por **usuário** (`actor_email`/`actor_user_id`), **ação** (`action`) e **período/data** (`created_at`), com paginação ou limite maior (estendendo `CompanyAdminManager.tsx` ou sub-rota/aba dedicada).
- **Rota/action de registro de evento de login/falha/MFA na auditoria** (para registrar tentativas de login e ações de MFA nos workspaces do usuário).
- **Testes Vitest:** tabela completa de permissões antes/depois para os 7 perfis atuais + matriz completa de testes para o perfil `visualizador`.

### 2.4 Pontos de extensão mínimos
- `src/proxy.ts:27-50`: checar `supabase.auth.mfa.getAuthenticatorAssuranceLevel()` apenas se existir sessão (leitura de claims do JWT, sem round-trip extra quando possível, ou apenas quando `aal1` com fator ativo) para encaminhar para `/login?mfa=1` (ou `/app/seguranca/mfa`), mantendo 100% intacto o caminho quando não há fator `aal2` pendente e a flag `mfa_required_roles` está desligada.
- `src/app/login/page.tsx:63-72` e `src/app/auth/callback/route.ts:8-12`: após login com sucesso, se `getAuthenticatorAssuranceLevel` indicar `nextLevel === "aal2"` e `currentLevel === "aal1"`, exibir etapa de código TOTP (`challengeAndVerify`) antes de ir para `/app`; disparar auditoria de login/falha via endpoint/action protegida (`try/catch`).
- `src/components/company/GroupsAndProfileTabs.tsx:155` (`UserProfileTab`) e/ou `src/components/company/CompanyAdminManager.tsx` (aba Segurança/Governança): adicionar card de MFA TOTP (QR Code via `mfa.enroll({ factorType: "totp" })`, `challengeAndVerify`, `unenroll`) e o toggle da chave `mfa_required_roles` por workspace.
- `src/lib/crm/rbac.ts:8-145`: adicionar `"visualizador"` ao union `AccessProfile`, `PROFILES` e matriz `M` (somente `R`, sem `E` e sem acesso a `security`/`audit` ou escrita). **Não** há enum/check constraint em `workspace_members.access_profile` no SQL (`0010:66` é `text`), logo não exige alteração destrutiva de schema.
- `src/app/app/agents/actions.ts`, `knowledge/actions.ts`, `templates/actions.ts`, `connections/*.ts`, `settings/evolution-actions.ts`, `app/actions.ts`, `inbox/context-actions.ts`, `cms/permissions.ts`: acrescentar guarda leve de permissão (`getCrmContext` + `assertCan`) e `logAudit(...)` envolvido em `try/catch`.

### 2.5 Riscos de regressão e testes que cobrem
| Risco | Impacto | Cobertura existente |
|---|---|---|
| Trancar usuários atuais fora do `/app` por erro no `proxy.ts`, `/login` ou `/auth/callback` | Crítico | **Nenhuma** (sem testes automatizados de login/proxy hoje) — exige extremo cuidado, flag `mfa_required_roles` desligada por padrão e testes E2E/unitários de decisão de rota |
| Quebra de decisão do `can()` para os 7 perfis atuais ou `wouldRemoveLastAdmin` | Alto | `src/lib/crm/crm.test.ts:43-77, 330-341` (parcial; precisa expandir para tabela completa de todos os 7 perfis × 29 recursos × 7 ações) |
| Visualizador conseguir editar agente/fluxo/conhecimento/KB ou exportar CSV | Alto | **Nenhuma** para ações que ainda só usam `requireSession()` |
| `cms_papel` em `src/lib/cms/permissions.ts:52-64` dar acesso de edição (`editor_conteudo`) a um `visualizador` | Médio | **Nenhuma** |
| Auditoria falhar e bloquear ação principal | Médio | `logAudit` já tem `try/catch` interno (`src/lib/crm/audit.ts:21-39`) |

### 2.6 Dúvidas
1. **MFA habilitado no Supabase Auth:** o projeto usa Supabase self-hosted (`/root/supabase/docker`, gateway `supabase-kong:8000` conforme `docs/RUNBOOK.md:14`). O GoTrue self-hosted está com `GOTRUE_MFA_TOTP_ENROLL_ENABLED=true` e `GOTRUE_MFA_TOTP_VERIFY_ENABLED=true` habilitados no `.env` do Supabase na VPS? *(Não é possível verificar pelo repositório).*
2. **Recuperação de administrador:** em `@supabase/auth-js`, `mfa.recoveryCodes` existe na tipagem, ou o caminho de recuperação será via outro Administrador da empresa (ou Console Global / CLI `auth.admin.mfa.deleteFactor` no servidor)? Precisamos definir qual fluxo documentar antes de ligar `mfa_required_roles`.
3. **Onde o usuário espera encontrar a ativação do MFA:** o P6 cita "Configurações" (`Settings`), mas no app hoje `/app/settings` é "Conexões e canais", enquanto o perfil do usuário e governança ficam em `/app/company` (abas `user_profile` e `governance`). Devemos colocar a ativação pessoal do MFA em `/app/company` (aba "Meu Perfil") com atalho direto no menu/TopBar (ou sub-rota `/app/seguranca`), e o toggle `mfa_required_roles` na aba "Governança" de `/app/company`?

---

## Parte 3 — Pacote P17: Operação — Health, Heartbeat do Worker, Deploy e Homologação

### 3.1 O que já existe, funciona e NÃO será tocado
- **Deploy e infraestrutura descrita no repositório:**
  - `Dockerfile:1-34`: multi-stage `node:22-alpine` (`deps` → `build` com `NEXT_PUBLIC_*` → `runner` com `.next/standalone`, `.next/static` e `dist/worker.mjs`); `HEALTHCHECK` chama `http://127.0.0.1:3000/api/health`.
  - `docker-compose.yml:1-32`: serviço `app` (porta `3001:3000`, `env_file: .env`, `restart: unless-stopped`, networks `web` + `supabase`) e serviço `worker` (mesma imagem `replyflow:latest`, `command: ["node", "dist/worker.mjs"]`, `healthcheck: disable: true`). **Não** possui seção `logging:` (rotação de logs Docker) nem `deploy.resources`.
  - `deploy/Caddyfile:1-5`: proxy Caddy alternativo (`reverse_proxy app:3000`); em produção, segundo `docs/RUNBOOK.md:12`, usa-se Nginx Proxy Manager.
  - `deploy-ssm.json:1-17`: comando AWS SSM (`AWS-RunShellScript` na instância `i-01da7492f7f1b1f72`) que faz `git pull origin main`, `docker compose build app`, `docker compose up -d app worker`, `sleep 5` e `curl -fsS http://127.0.0.1:3001/api/health`.
  - `vercel.json:1-4`: cron residual `0 3 * * *` para `/api/cron/tick`.
  - `docs/RUNBOOK.md:1-126`: documenta arquitetura (`/opt/replyflow`, Supabase self-hosted em `/root/supabase/docker`, `supabase_default`, `http://supabase-kong:8000`), comandos diários, `/opt/replyflow/deploy/update.sh`, rollback (`replyflow:prev`), reprocessamento de `webhook_events`, backup diário às 03:00 e setup Meta.
- **Worker e Healthcheck atuais:**
  - `scripts/worker.ts:1-35`: loop contínuo `tick(20_000)` com intervalo `WORKER_IDLE_MS` (padrão `3000` ms).
  - `src/lib/runtime/worker.ts:135-186`: `tick()` reprocessa `webhook_events` presos/falhos, consome `jobs` via `claim_jobs`, renova tokens IG, roda `checkAllSlas()` e `purgeArchivedKnowledgeBases()` (ambos com `try/catch`).
  - `src/app/api/health/route.ts:8-26`: retorna JSON `{ ok: true, db_ms, jobs_due, webhook_failed }` (status 200) ou `{ ok: false, error }` (status 503).
  - `src/app/api/cron/tick/route.ts:9-19`: endpoint protegido por `Authorization: Bearer ${env.cronSecret}` que executa `tick(45_000)`.
- **Ambiente** (`.env.example:1-37` e `src/lib/env.ts:8-67`): confirma uso de Supabase self-hosted na VPS (`SUPABASE_DOCKER_NETWORK=supabase_default`, `SUPABASE_INTERNAL_URL=`), além de chaves Meta/Instagram, `TOKEN_ENCRYPTION_KEY`, `CRON_SECRET`, `OPENAI_*` e `WORKER_IDLE_MS`. *(Nota: `GEMINI_API_KEY` aparece em `src/lib/cms/embeddings.ts:30`, embora não esteja listada no `.env.example`.)*

### 3.2 O que existe parcialmente e será estendido
- **`src/app/api/health/route.ts`**: já verifica banco, `jobs_due` e `webhook_failed`, mas **não** monitora se o `worker` está vivo (em `docker-compose.yml:24-25` o container `worker` tem `healthcheck: disable: true`). Podemos estender o JSON **somente adicionando** campos (ex.: `worker_ok`, `worker_last_heartbeat_at`, `worker_age_s`) sem remover ou alterar `ok`, `db_ms`, `jobs_due`, `webhook_failed`.
- **`docs/RUNBOOK.md`**: já cobre operação básica, mas faltam:
  - Diagnóstico e limpeza segura de disco na EC2 (hoje em 96%, meta < 70%, mantendo `replyflow:prev`).
  - Estratégia e decisão documentada de **homologação** (isolamento de variáveis/banco/instâncias Evolution/Meta).
  - Checklist completo de deploy seguro (migration antes → build → up → health → smoke → rollback).
  - Procedimento de alarme (CloudWatch / cron / Uptime externo) para parada do worker (< 5 min) e disco.
  - Roteiro de treinamento do time comercial.
- **`.env.example`**: faltam comentários/variáveis opcionais para homologação/alertas se adotadas (ex.: `WORKER_HEARTBEAT_STALE_SECONDS`, `GEMINI_API_KEY`).

### 3.3 O que não existe e será criado
- **Tabela ou coluna aditiva de heartbeat do worker + migration `0023_worker_heartbeat.sql` + `0023_worker_heartbeat.rollback.sql`**:
  - Tabela leve (ex.: `public.worker_heartbeats` com `worker_id text primary key`, `last_tick_at timestamptz`, `last_processed int`, `last_ms int`, `last_error text`, `updated_at timestamptz`; RLS habilitado para `service_role`/leitura autenticada sem dados sensíveis).
- **Script `deploy/update.sh`** (atualmente referenciado em `docs/RUNBOOK.md:53`, mas ausente no repositório Git) e **proposta de `logging` (rotação `json-file` `max-size: 20m`, `max-file: 5`)** no `docker-compose.yml` para revisão do usuário (nunca aplicada automaticamente).
- **Documentação operacional complementar** (em `docs/RUNBOOK.md` ou arquivos em `docs/`):
  - Roteiro de diagnóstico e limpeza segura de disco EC2.
  - Guia de decisão e setup de **Homologação** (comparando: workspace separado no mesmo Supabase vs. segundo projeto/instância Supabase vs. branch Supabase — nota: em Supabase self-hosted Docker, não há "Supabase Branches" gerenciado da nuvem; logo as opções reais são workspace de teste separado ou segunda stack/banco Postgres de homologação).
  - Roteiro de teste de alerta de parada do worker (< 5 min) e instruções de alarme externo/CloudWatch.
  - Roteiro de treinamento do time comercial (Inbox, `#off`/`#on`, Funil, Agenda).

### 3.4 Pontos de extensão mínimos
- `src/lib/runtime/worker.ts:185` (fim de `tick()`): gravar/atualizar heartbeat na tabela `worker_heartbeats` dentro de `try/catch` isolado (falha de heartbeat nunca derruba o `tick()`).
- `src/app/api/health/route.ts:12-22`: consultar `worker_heartbeats` (opcional/graceful se migration `0023` ainda não foi aplicada!) e acrescentar campos `worker_ok`, `worker_age_s`, `worker_last_tick_at` ao payload mantendo exatamente `ok`, `db_ms`, `jobs_due`, `webhook_failed`.

### 3.5 Riscos de regressão e testes que cobrem
| Risco | Impacto | Cobertura existente |
|---|---|---|
| Alterar o contrato de `/api/health` e quebrar `Dockerfile` `HEALTHCHECK` ou `deploy-ssm.json` | Alto | **Nenhuma** automatizada; o contrato `{ ok, db_ms, jobs_due, webhook_failed }` precisa ser preservado e `health` deve continuar retornando `200` se a tabela `worker_heartbeats` ainda não existir antes da migration |
| Execução de limpeza de disco apagar volume do Supabase (`supabase_default` / `postgres` data) ou imagem `replyflow:prev` | Crítico | Nenhuma — por regra P17, **nenhum** comando destrutivo é executado pelo agente; apenas roteiro revisável sem `docker volume prune` |
| Homologação misturar webhooks reais do WhatsApp/Instagram ou enviar mensagens a contatos reais | Crítico | Nenhuma — exige isolamento explícito de `INSTANCE`/número de teste e URLs no roteiro |

### 3.6 Dúvidas
1. Qual formato de alerta externo prefere receber caso `/api/health` indique `worker_ok: false` ou HTTP 503 (e-mail via AWS SNS/CloudWatch, UptimeRobot/Healthchecks.io, ou webhook para WhatsApp/Slack)?
2. Para homologação no servidor self-hosted atual (com disco em 96%), prefere: (A) inicialmente um **workspace de homologação** isolado com número WhatsApp de teste após liberar disco, ou (B) subir um **banco/stack separado** em outro diretório/servidor após limpeza/expansão do EBS?
3. O arquivo `/opt/replyflow/deploy/update.sh` mencionado em `docs/RUNBOOK.md:53` existe apenas na EC2 hoje — deseja trazê-lo para `deploy/update.sh` no repositório?

---

## Parte 4 — (a) Auditoria Multiempresa (Multi-Workspace / Multi-Company)

> **Regra Máxima:** a plataforma é multiempresa (`workspaces`, `workspace_groups`, `empreendimentos`). Villamar e Grupo Mendes são apenas o primeiro cliente. Tudo abaixo foi localizado no código atual com sugestão de generalização (risco e esforço), **sem nenhuma alteração nesta fase**.

### 4.1 Hardcodes críticos de cliente/usuário/workspace (Prioridade Alta)

| Arquivo:Linha | O que está travado hoje | Como generalizar | Risco | Esforço |
|---|---|---|---|---|
| `src/lib/supabase/server.ts:76` | `user.email?.toLowerCase() === "carlos@conexaoagil.com.br"` define `isSuperAdmin` | Mover para lista de e-mails ou flag `SUPER_ADMIN_EMAILS` em variável de ambiente (ou tabela/claim `platform_admins` no banco) | Médio | P |
| `src/lib/company/multi-company.ts:184` | Mesma checagem hardcoded `carlos@conexaoagil.com.br` para listar até 40 workspaces | Reusar `isSuperAdmin` vindo da env/tabela de plataforma | Médio | P |
| `src/app/app/admin/page.tsx:19,65`, `actions.ts:8`, `ai-actions.ts:12`, `usage-actions.ts:8`, `kickoff/page.tsx:15`, `AdminUsersManager.tsx:218` | Verificação hardcoded de `carlos@conexaoagil.com.br` como gate do Console Global e VIP eterno | Centralizar helper `isPlatformSuperAdmin(email)` lendo `process.env.SUPER_ADMIN_EMAILS` | Médio | P |
| `src/app/app/layout.tsx:45,147` e `src/app/page.tsx:452` | E-mail de suporte/upgrade hardcoded `carlos@conexaoagil.com.br` na UI pública e no banner de suspensão/trial | Ler de `NEXT_PUBLIC_SUPPORT_EMAIL` (`.env`) ou configuração white-label da plataforma | Baixo | P |
| `src/lib/whatsapp/evolution.ts:15` | URL de fallback com UUID fixo de instância: `.../instance/1fe77663-64a4-412e-b088-06b84486a74c/dashboard` | Usar apenas base URL configurável (`EVOLUTION_MANAGER_URL` ou `""`) sem UUID de instância | Baixo | P |
| `src/lib/kickoff/villamar-questions.ts:1-544` | Módulo inteiro específico do cliente ("Shopping Villamar", `@villamarshopping`, `grupomendes.gupy.io`, "Praia Grande", "Santos", CDU/CO, Fiador PF) | Tornar `/kickoff` genérico por `project_slug` (`/kickoff/[slug]` ou config JSON em tabela `kickoff_templates` por workspace), movendo as perguntas do Villamar para seed no banco | Médio | G |
| `src/app/kickoff/page.tsx:5-6`, `actions.ts:5,44`, `KickoffFormClient.tsx:8-410` | Rota `/kickoff` inteira fixa para `"Shopping Villamar"` / `"Grupo Mendes \| Conexão Ágil"`, `STORAGE_KEY = "gm_villamar_kickoff_form_v2"`, CSV/JSON `kickoff-shopping-villamar.*`, placeholder `nome@grupomendes.com.br` | Parametrizar por slug/workspace carregando título, marca e questionário do banco; manter `/kickoff` redirecionando ou servindo template default apenas por compatibilidade | Médio | G |
| `src/app/app/admin/page.tsx:138`, `admin/kickoff/page.tsx:7,22,40`, `KickoffResponsesViewer.tsx:5,61,110`, `src/lib/help/page-help.ts:328` | Painel de respostas filtrado fixo por `.eq("project_slug", "villamar")`, título `"Respostas de Kickoff — Shopping Villamar"` e arquivos `kickoff-villamar-*` | Listar todos os `project_slug` dinamicamente com filtro por projeto e nome de exportação baseado no `project_slug` | Baixo | M |

### 4.2 Textos, placeholders, presets e heurísticas específicas de Shopping/Cliente (Prioridade Média)

| Arquivo:Linha | O que está específico hoje | Como generalizar | Risco | Esforço |
|---|---|---|---|---|
| `src/components/company/CompanyAdminManager.tsx:519` | Paleta preset rotulada `"Villamar Azul"` (`#0c4a6e`, `#0284c7`) | Renomear rótulo genérico (ex.: `"Azul Oceano"` / `"Corporativo Azul"`) mantendo as mesmas cores | Baixo | P |
| `src/components/crm/DealsBoard.tsx:402` | Placeholder `"Ex.: Locação de loja – Shopping Villamar"` | Trocar para placeholder genérico (ex.: `"Ex.: Proposta comercial / Novo contrato"`) ou dinâmico com `workspaceName` | Baixo | P |
| `src/components/crm/ProductsManager.tsx:653` | Placeholder de tags `"villamar, 1-piso, ancora"` | Trocar para `"ex: destaque, categoria-a, promocao"` | Baixo | P |
| `src/components/queues/QueuesManager.tsx:310` | Placeholder `"Ex.: Elétrica, Comercial Villamar, Bombeiros"` | Trocar para `"Ex.: Suporte N1, Comercial, Financeiro"` | Baixo | P |
| `src/components/knowledge/KnowledgeImageUploader.tsx:54,83` | Placeholders `"Ex: Fachada Shopping Villamar"` e `"Ex: Perspectiva externa e área de lazer do Shopping Villamar em Praia Grande"` | Trocar para exemplos genéricos (`"Ex: Foto principal do produto ou unidade"` e `"Ex: Vista frontal, ambiente ou detalhe relevante"`) | Baixo | P |
| `src/components/cms/CmsOverviewClient.tsx:47,133,231,240,245,253,258` | Estado inicial `tipo = "shopping"`, textos `"4 shoppings"`, placeholders `"Shopping Villamar"`, `"shopping-villamar"`, `"villamar, villa mar, shopping do centro"` | Iniciar `tipo` genérico (`"unidade"` ou primeiro do select), usar exemplos neutros (`"Ex.: Unidade Centro"`, `"unidade-centro"`, `"centro, matriz"`) | Baixo | P |
| `src/app/app/cms/actions.ts:78,127,854` | Fallback `tipo_negocio \|\| "shopping"` ao criar/atualizar/importar empreendimento | Usar fallback neutro `"unidade"` ou `"geral"` (mantendo `"shopping"` suportado no select) | Baixo | P |
| `src/app/app/company/actions.ts:249` | Mensagem de erro `"Informe uma URL pública válida (ex.: https://grupomendes.com.br)."` | Trocar exemplo para `"https://suaempresa.com.br"` | Baixo | P |
| `src/components/company/GroupsAndProfileTabs.tsx:229,507,530,619,661,677` | Placeholders `"Grupo Mendes"`, `"Shopping Villamar"`, `"Shopping Center"`, `"GMendes Participações Ltda."`, `"Malls, Incorporações, Serviços..."` | Trocar por placeholders neutros (`"Ex.: Holding Alfa"`, `"Ex.: Unidade Sul"`, `"Ex.: Varejo / Serviços"`, `"Ex.: Alfa Participações Ltda."`) | Baixo | P |
| `src/components/company/WorkspaceHubClient.tsx:100,118,134,142,159,719,742` | Placeholders `"Grupo Mendes"`, `"GMendes Participações Ltda."`, `"Malls, Incorporações, Serviços, Energia..."`, `"https://grupomendes.com.br/"`, `"contato@grupomendes.com.br"`, `"Ex.: Praiamar Shopping"`, `"Shopping Center"` | Trocar por placeholders neutros genéricos | Baixo | P |
| `src/components/builder/InstagramPhoneMockup.tsx:190,232` | Handle de exemplo hardcoded `conexaoagil` no mockup | Usar `@suaempresa` ou prop `handle` da conta conectada | Baixo | P |
| `src/lib/help/page-help.ts:44,132` | Textos de ajuda citam `"lojistas, condôminos"` | Usar termos amplos (`"clientes, parceiros, contas B2B e usuários finais"`) | Baixo | P |
| `src/lib/crm/areas.ts:32,144-193` | `OPERATIONAL_QUEUE_PRESETS` e descrição de `relationship` vêm com presets de shopping (`"Relacionamento Lojistas (B2B)"`, `"Bombeiros & Segurança"`, `"Logística & Docas"`) | Organizar presets por segmento/template em `workspaces.settings` ou catálogo de presets (Geral/SaaS, Varejo/Serviços, Shopping/Imobiliário) mantendo compatibilidade dos IDs | Baixo | M |
| `src/lib/ai/agent-service.ts:182` e `src/lib/crm/ticket-routing.ts:90,92` | Prompt de fallback lista filas de shopping/prédio e `ticket-routing` tem `["relacionamento", "lojista", "b2b"]` + `"lojista", "condomino"` | Ler lista de filas reais do workspace (já faz quando existem filas!) e tornar keywords de roteamento extensíveis por configuração do workspace | Baixo | M |
| `src/lib/runtime/process-event.ts:635` | Prompt multi-área cita `"compra/locação/lead"` e `"cliente B2B/lojista/suporte"` | Tornar descrições das áreas configuráveis por workspace ou usar texto neutro (`"vendas/comercial"`, `"pós-venda/suporte B2B"`) | Baixo | P |
| `src/lib/cms/intent.ts:40-41`, `src/lib/cms/orchestrator.ts:25`, `src/lib/knowledge/search.ts:23` | Comentários citam `"praiamar", "brisamar", "villamar"`; `intent.ts:41` filtra `["shopping", "unidade", "edificio", "centro"]`; `search.ts:23` tem `"loja", "lojas", "shopping", "unidade", "unidades"` nas stopwords | Comentários são inofensivos (limpar em refatoração futura); stopwords de domínio podem ficar parametrizáveis ou mantidas apenas como tokens de ruído genéricos quando não afetarem outros nichos (cuidado: se um cliente vende software para *lojas*, `"loja"` como stopword em `search.ts:23` pode ocultar buscas como `"sistema para loja"` — ideal mover stopwords de domínio para `workspaces.settings`!) | Médio | M |

### 4.3 Itens intencionalmente de cliente / seed / testes (Manter isolados fora do core)
- `scripts/seed-grupo-mendes-cms.ts:1-1517`: script de seed específico (OK ficar em `scripts/`, mas **nunca** importado em `src/`).
- `supabase/migrations/0020_workspace_groups_details_and_company_status.sql:28-278` e `0021_cleanup_duplicate_test_workspaces.sql:4-16`: migrations já aplicadas que contêm UUID fixo `466cff5e-cd5b-4283-a5b2-1663b120ecb3` e dados do Grupo Mendes. **Não editar** migrations já aplicadas (regra P0); futuras migrations devem ser 100% agnósticas de empresa.
- `src/lib/cms/cms.test.ts`, `src/lib/company/multi-company.test.ts`, `src/lib/crm/crm.test.ts`, `src/lib/knowledge/knowledge.test.ts`: fixtures de teste unitário que usam nomes como `"Shopping Villamar"`, `"Praiamar"`, `"Grupo Mendes"` — podem permanecer nos testes atuais ou ser substituídas por nomes fictícios se desejado (não bloqueia multiempresa em runtime).

---

## Parte 5 — (b) Padrões de UX/UI e Navegação

### 5.1 Shell do `/app` e Navegação
- **Layout raiz do `/app`** (`src/app/app/layout.tsx:99-160`):
  - Flexbox `h-full flex-col md:flex-row` com CSS vars dinâmicas de marca (`buildBrandCssVars` para `--color-brand-*`).
  - Composto por: `<Sidebar />` (desktop `md:flex`, recolhível via `localStorage` `nx.sidebar.collapsed` em `w-64` / `w-16`, grupos colapsáveis via `nx.sidebar.closed`), `<main className="min-h-0 flex-1 overflow-y-auto pb-16 md:pb-0 flex flex-col">` contendo `<TopBar />`, banner condicional de trial/expiração, `{children}` e `<MobileNav />` (barra inferior fixa no mobile + drawer "Mais").
- **TopBar** (`src/components/layout/TopBar.tsx:85-274`):
  - Altura `h-14 sticky top-0 z-20`, busca global (`GET /app/search?q=...`), seletor de empresa ativa (`accessibleCompanies`, troca via `switchActiveCompanyAction` + `router.refresh()`), badge `"Somente leitura"` quando `isReadOnlyGroupViewer`, botão `"Ajuda"` (modal alimentado por `getPageHelp(pathname, search)` em `src/lib/help/page-help.ts`) e sino de notificações (`unreadCount` com cache 20s).
- **Menu lateral** (`src/components/layout/nav-config.ts:47-103`):
  - 6 grupos: Início (`/app`), Comercial (`inbox?area=commercial`, `contacts`, `deals`, `lead-intelligence`, `crm/companies`, `crm/products`, `crm/activities`), Relacionamento (`inbox?area=relationship`, `inbox?area=public`, `tickets`, `queues`, `templates`), IA e Automação (`cms`, `agents`, `flows`, `knowledge`, `automations`), Dados (`reports`, `imports`), Configurações (`workspaces`, `company`, `settings`, `wizard`, `admin` `superAdminOnly`).
  - Visibilidade filtrada em `layout.tsx:90-92` por `can(profile, i.resource, "R") || can(profile, i.resource, "C")`.

### 5.2 Design System, Tokens e Componentes Reutilizáveis
- **Tokens CSS (`src/app/globals.css:3-33`):** Tailwind v4 (`@import "tailwindcss"` + `@theme`), cor primária `--color-brand-600` (`#7c3aed`, sobrescrita por white-label), fundo `bg-zinc-50 text-zinc-900`, utilitários padrão: `.input`, `.label`, `.btn`, `.btn-primary`, `.btn-secondary`, `.btn-ghost`, `.btn-danger`, `.card` (`rounded-xl border border-zinc-200/90 bg-white`).
- **Containers de página:** `mx-auto max-w-5xl` ou `max-w-6xl space-y-6|8 p-4 sm:p-8` (exceto Inbox/FlowBuilder que usam tela cheia).
- **Componentes reutilizáveis oficiais:**
  - `src/components/ui/page.tsx`: `PageHeader` (ícone, título `text-2xl font-bold`, descrição `text-sm text-zinc-500`, `breadcrumb` e `actions`), `StatCard` (com `tone`), `EmptyState` (card tracejado centralizado com título, descrição e ação), `Badge` (`rounded-full px-2 py-0.5 text-[11px]`), `BarList`.
  - `src/components/ui/Modal.tsx`: `Modal` (ESC fecha, responsivo bottom-sheet no mobile, tamanhos `sm`..`2xl`), `Field` (`label`, `hint`, `required`), `Feedback` (`role="status"` verde/vermelho com botão fechar).
  - `src/components/ui/ConfirmDialog.tsx`: diálogo padronizado para ações destrutivas (suporta `danger`, `pending`, `error`).
- **Páginas de Configurações atuais:**
  - `/app/workspaces` (`WorkspaceHubClient.tsx`): hub consolidado de Grupos e empresas.
  - `/app/company` (`CompanyAdminManager.tsx`): 10 abas locais via estado React (`overview`, `groups`, `user_profile`, `profile`, `brand`, `teams`, `rbac`, `sla`, `fields`, `governance`).
  - `/app/settings` (`settings/page.tsx`): dedicada a **Conexões e Canais** (Evolution API, WhatsApp Cloud, Agenda, Roteamento por Canal, Instagram).
- **Estados de carregamento, vazio e erro:**
  - **Carregamento:** `src/app/app/loading.tsx` provê skeleton global em pulso (`animate-pulse`) para todas as rotas de `/app/*`; botões usam `useTransition` (`pending`) + `Loader2 animate-spin` ou texto de progresso.
  - **Vazio:** uso parcial de `<EmptyState />` (ex.: `CompanyAdminManager`, `deals`, `reports`, `search`), enquanto várias páginas ainda fazem cards `border-dashed` inline (`agents/page.tsx:48`, `knowledge/page.tsx:161`, `flows/page.tsx:94`).
  - **Erro:** feito inline por formulário/ação com `<Feedback />` ou banner `bg-red-50 text-red-700`; **não existe** nenhum `error.tsx`, `not-found.tsx` ou `global-error.tsx` em `src/app/`!

### 5.3 Problemas de navegabilidade existentes (somente listados — não alterar agora)
1. **Ausência de `error.tsx` e `not-found.tsx` em `src/app/app/`**: qualquer exceção não tratada em Server Component cai na tela genérica do Next.js sem barra de navegação nem botão "Voltar ao Início".
2. **Nomenclatura/rota confusa de Configurações**: `/app/settings` exibe "Conexões e canais", enquanto configurações da empresa, meu perfil, RBAC e auditoria estão em `/app/company` (com 10 abas internas que **não** sincronizam com `?aba=` na URL — recarregar a página ou compartilhar link sempre volta para a aba `"overview"`).
3. **Inconsistência do cabeçalho entre páginas**: módulos novos usam `<PageHeader />` com breadcrumb (`company`, `workspaces`, `cms`, `deals`, `reports`), enquanto módulos legados (`agents`, `flows`, `knowledge`, `settings`, `admin`) ainda renderizam `<h1>` manual sem breadcrumb.
4. **Menu lateral longo (23 links em 6 grupos) e 3 links apontando para `/app/inbox` com query string**: no mobile (`MobileNav.tsx:24`), o atalho rápido "Inbox" aponta fixo para `?area=commercial`, e `MobileNav` fecha apenas quando `pathname` muda (`useEffect(..., [path])` na linha 18), logo alternar entre `?area=commercial`, `?area=relationship` e `?area=public` pelo drawer "Mais" **não fecha o drawer** automaticamente porque `path` permanece `/app/inbox`!
5. **`/app/company` tem 10 abas em barra horizontal sem indicação clara de rolagem no mobile** e mistura configurações pessoais (`user_profile` — onde idealmente entra MFA pessoal) com configurações organizacionais (`rbac`, `sla`, `governance`).
6. **`src/app/app/admin/page.tsx` e `admin/kickoff/page.tsx`**: `admin` é acessível apenas pelo item "Console global" (`superAdminOnly`), e a tela de kickoff não tem ajuda contextual para outras rotas sem mapeamento específico em `src/lib/help/page-help.ts` (que cai em fallback genérico).
7. **Links de auditoria/ativação sem rota dedicada**: hoje a trilha de auditoria só é visível dentro da 10ª aba (`governance`) de `/app/company` limitada a 100 linhas, sem filtro por usuário/ação/data nem link direto a partir de `/app/reports` (que mostra apenas os 8 últimos logs sem botão "Ver trilha completa").
