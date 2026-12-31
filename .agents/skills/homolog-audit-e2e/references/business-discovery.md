# Fase 1 — Descoberta de Negócio, Arquitetura e Regras

Este guia orienta a engenharia reversa do repositório antes de qualquer teste
online. Todas as afirmações sobre regras de negócio e papéis devem apontar
evidência concreta (`arquivo:linha`).

## 1. Superfície a Mapear no Repositório

| Camada | Onde inspecionar | O que extrair |
| --- | --- | --- |
| Rotas de UI | `src/app/**/page.tsx`, `layout.tsx`, `error.tsx`, `global-error.tsx` | Rotas públicas, autenticadas (`/app/**`), portais e consoles (`/admin/**`, `/dashboard/**`, `/lojista/**`, `/portal/**`) |
| APIs / Endpoints | `src/app/api/**/route.ts` | Método HTTP, schema de entrada (`zod`), checagem de auth/role, códigos de erro |
| Banco & RLS | `supabase/migrations/*.sql` | Tabelas, FKs, referências soft (`*_id` sem FK), políticas RLS, funções `SECURITY DEFINER`, triggers |
| Serviços e domínio | `src/lib/**`, `src/context/**`, `src/components/**` | Regras de negócio, clientes Supabase, mailer (Resend/SMTP), chamadas de IA |
| Processos assíncronos | `scripts/worker.ts`, `supabase/migrations/0002_cron.sql`, `/api/cron/**` | Filas, heartbeat, intervalo de polling (`WORKER_IDLE_MS`), jobs recorrentes |
| Segurança HTTP | `next.config.ts`, `vercel.json`, middleware/proxy | Headers (`CSP`, `HSTS`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`) |
| Testes existentes | `tests/**/*.test.ts`, `tests/e2e/**/*.spec.ts`, `playwright.config.ts` | Fluxos já cobertos, credenciais de teste (`E2E_*`), lacunas |

## 2. Extração de Atores e Papéis

Identifique papéis exclusivamente a partir do código de autenticação e
autorização (exemplos típicos neste repositório):

- `anon` (visitante público: landing, widget, formulários públicos, convites);
- Usuário autenticado de workspace (membro/operador/admin de workspace — checar
  funções de guarda em `src/lib` e `workspace_members`/roles nas migrações);
- Super Admin global (checar uso de `SUPER_ADMIN_EMAILS` no servidor);
- Worker / Cron (`CRON_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`).

Marque explicitamente qualquer rota ou API em que o papel esperado esteja
ambíguo ou verificado apenas na interface.

## 3. Inventário de Funcionalidades (Given / When / Then)

Para cada funcionalidade (`FN-001`, `FN-002`, ...), registre:

- **ID e Nome:** identificador curto + ação de negócio.
- **Rota e API(s):** URL de tela e padrão de endpoint acionado.
- **Atores permitidos e proibidos.**
- **Tabelas/Coleções tocadas:** derivadas das chamadas `.from(...)` / RPC.
- **Critérios Given / When / Then:**
  - Caminho feliz;
  - Caminhos alternativos;
  - Exceções e bordas (campos vazios, textos extensos, duplo clique, sessão
    expirada, usuário sem permissão, offline).

## 4. Checklist de Auditoria Estática de Arquitetura

Verifique e cite `arquivo:linha`:

1. **Lógica de negócio vazada na UI:** cálculos críticos, decisões de status,
   limites ou validações de permissão executados somente em Client Components.
2. **Validação server-side ausente:** `route.ts` que aceita `req.json()` sem
   schema (`zod`) ou grava campos privilegiados vindos do cliente (`role`,
   `status`, `plan`, `workspace_id`, `owner_id`).
3. **Exposição de segredos:** busca por `SUPABASE_SERVICE_ROLE_KEY`,
   `TOKEN_ENCRYPTION_KEY`, `CRON_SECRET`, `OPENAI_API_KEY`, `RESEND_API_KEY`,
   `SMTP_PASS` ou segredos em `NEXT_PUBLIC_*` ou arquivos `"use client"`.
4. **Headers de segurança:** verificar `next.config.ts`/`vercel.json` quanto a
   `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options` (ou
   `frame-ancestors`), `X-Content-Type-Options: nosniff` e `Referrer-Policy`.
5. **Exceções engolidas:** blocos `catch {}` vazios, `catch` que só chama
   `console.log` sem propagar/notificar, ou respostas `500` expondo
   `err.message`/`stack`/erros de Postgrest.
6. **Autorização inconsistente:** rotas `/api/**` sem verificação de sessão ou
   que usam `service_role` sem checar propriedade (`workspace_id` / `user_id`).

## 5. Formato JSON de Saída da Descoberta

Retorne JSON estruturado compatível com `run_full_audit.py`:

```json
{
  "objetivo_app": "Resumo fiel em 1-2 frases baseado no código e PRD/README",
  "stack_detectada": "Next.js 16 + Supabase (Postgres) + Tailwind + Playwright",
  "atores_papeis": ["anon", "usuario_workspace", "super_admin", "worker_cron"],
  "funcionalidades": [
    {
      "id": "FN-001",
      "nome": "Nome curto da funcionalidade",
      "rota": "/app/...",
      "descricao": "O que faz e regra principal",
      "colecoes_esperadas": ["tabela_a", "tabela_b"],
      "fluxos_given_when_then": ["Dado ... Quando ... Então ..."]
    }
  ],
  "riscos_arquitetura": ["[arquivo:linha] Descrição objetiva do risco"]
}
```

## 6. Como Gerar `fault-targets.json` para a Fase 3

A partir das funcionalidades que realizam mutação ou carregamento via API, gere
`.agents/skills/homolog-audit-e2e/scripts/fault-targets.json` (sem dados reais):

```json
[
  {
    "id": "FN-001",
    "name": "Criar item de exemplo",
    "route": "/app/rota-alvo",
    "apiPattern": "**/api/recurso**",
    "method": "POST",
    "actionName": "Salvar|Criar|Enviar",
    "fill": [
      { "label": "Nome", "value": "qa_e2e_nome_teste" },
      { "label": "CPF", "value": "123.456.789-00", "sensitive": true }
    ]
  }
]
```

Campos marcados com `"sensitive": true` são verificados pelo script da Fase 3
para garantir que **não** vazem em claro no e-mail enviado ao suporte.
