# Fase 3 — Contrato de Tratamento de Erros, E-mail ao Suporte e LGPD

Este documento define o padrão de referência que a auditoria valida em
homologação e orienta correções em Next.js App Router + Supabase.

> **Nota:** o aplicativo em `src/` pode ainda não implementar integralmente este
> contrato. A auditoria deve relatar cada lacuna com severidade (P0–P3) usando
> os exemplos abaixo como referência de solução.

## 1. Fundamentação Legal e de Segurança

- **LGPD (Lei nº 13.709/2018), Art. 46 e Art. 11:** enviar integralmente "todos
  os dados da tela e logs" em texto puro por e-mail expõe senhas, tokens JWT,
  cookies, CPFs e dados sensíveis, gerando risco de incidente notificável à
  ANPD em até **3 dias úteis** (Resolução CD/ANPD nº 15/2024).
- **OWASP A09:2025 (CWE-532):** proibição de gravação/envio de dados sensíveis
  em logs e alertas.
- **OWASP CWE-209:** a interface nunca deve exibir stack trace, caminho interno
  de arquivo, `PostgrestError`, detalhes SQL ou nomes de bibliotecas ao usuário.

## 2. Captura em 3 Camadas no Frontend

Error Boundaries do React **não** capturam erros em handlers de eventos (cliques)
nem em código assíncrono. Exige-se captura combinada:

1. **Camada de renderização:** `src/app/error.tsx` e `src/app/global-error.tsx`.
2. **Camada de eventos e ações assíncronas:** wrapper/helper com `try/catch`
   nas chamadas de API e Server Actions que encaminha erro sanitizado para o
   endpoint de relato e exibe feedback amigável com `correlationId`.
3. **Camada global do navegador:** listeners `window.addEventListener('error', ...)`
   e `window.addEventListener('unhandledrejection', ...)` para exceções não
   capturadas, com throttle para evitar tempestade de requisições.

## 3. Os 8 Itens Obrigatórios do E-mail ao Suporte

Todo e-mail diagnóstico enviado ao suporte (`TECH_SUPPORT_EMAIL`) deve conter:

- **(a)** Funcionalidade afetada (`feature` / `FN-xxx`);
- **(b)** Tela / rota atual (`route`);
- **(c)** Botão / ação acionada (`action`);
- **(d)** Dados da tela **sanitizados** (sem senhas, tokens, chaves ou PII
  sensível em claro);
- **(e)** Logs de frontend (breadcrumbs + console recente) e backend
  correlacionados pelo mesmo `correlationId`;
- **(f)** Stack trace completo (apenas no e-mail interno do suporte, nunca na UI);
- **(g)** Lista exata de **tabelas/coleções** acessadas na operação;
- **(h)** Timestamp ISO-8601, ambiente (`homolog`/`staging`) e versão/commit.

## 4. Mensagem Amigável Mínima na Interface

Em qualquer erro inesperado (HTTP 500, timeout ou offline), a UI deve:

- Encerrar spinners/estados de carregamento (sem travar a tela);
- Exibir um alerta (`role="alert"`) informando possível **instabilidade**;
- Orientar o usuário a **tentar novamente em outro momento** ou **fechar e
  reabrir a página**;
- Informar que o **suporte já foi notificado** e está atuando;
- Exibir um protocolo curto (`correlationId`, ex.: `ERR-4A9F12BC`);
- **Não** exibir `TypeError`, `ReferenceError`, `PostgrestError`, stack trace ou
  caminhos de arquivo.

## 5. Proteção contra Alert Storm e Fallback de Envio

- **Fingerprinting e deduplicação:** gerar hash SHA-256 curto de
  `{ feature, screen, errorCode, topFrame }` e suprimir duplicatas dentro de
  uma janela (ex.: 5 minutos), contabilizando `suppressedCount`.
- **Múltiplas instâncias:** em serverless/containers (Vercel, Docker), o mapa
  em memória serve apenas por instância; persista a janela em **tabela Postgres
  (Supabase)** ou **Redis**.
- **Fallback/fila de e-mail:** caso Resend ou SMTP (`nodemailer`) falhem,
  registrar o alerta sanitizado em tabela de fila/outbox no Supabase para
  reprocessamento pelo worker, sem derrubar a resposta ao usuário.

## 6. Código de Referência — Next.js Route Handlers + Supabase

### 6.1 Contexto de Correlação (`AsyncLocalStorage`)

```ts
// Referência: src/lib/observability/request-context.ts
import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";

export interface TableAccess {
  table: string;
  operation: string;
  durationMs?: number;
  failed?: boolean;
}

export interface RequestAuditStore {
  correlationId: string;
  feature?: string;
  route: string;
  userId?: string;
  tables: TableAccess[];
  logs: Array<{ ts: string; level: string; msg: string }>;
}

export const auditContext = new AsyncLocalStorage<RequestAuditStore>();

export function trackCollectionAccess(entry: TableAccess) {
  const store = auditContext.getStore();
  if (store) store.tables.push(entry);
}

/**
 * Envolve chamadas de tabela do supabase-js para registrar automaticamente
 * quais tabelas foram acessadas durante a requisição.
 */
export function wrapSupabaseFrom<T extends { from: (relation: string) => any }>(
  client: T,
) {
  return new Proxy(client, {
    get(target, prop, receiver) {
      if (prop === "from") {
        return (relation: string) => {
          trackCollectionAccess({ table: relation, operation: "from" });
          return target.from(relation);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

export async function withAuditContext(
  req: NextRequest,
  handler: (store: RequestAuditStore) => Promise<NextResponse>,
): Promise<NextResponse> {
  const correlationId =
    req.headers.get("x-request-id") ||
    `ERR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

  const store: RequestAuditStore = {
    correlationId,
    feature: req.headers.get("x-feature-id") ?? undefined,
    route: `${req.method} ${req.nextUrl.pathname}`,
    tables: [],
    logs: [],
  };

  return auditContext.run(store, async () => {
    const res = await handler(store);
    res.headers.set("x-request-id", correlationId);
    return res;
  });
}
```

### 6.2 Sanitização LGPD e Deduplicação de Alertas

```ts
// Referência: src/lib/observability/support-alert.service.ts
import crypto from "node:crypto";

const REDACT_KEYS =
  /pass(word)?|senha|token|secret|authorization|cookie|cvv|card|cartao|apikey|api_key|private_key|service_role/i;
const CPF_REGEX = /\b(\d{3})\.?(\d{3})\.?(\d{3})-?(\d{2})\b/g;

export function sanitizeForLgpd(input: unknown, depth = 0): unknown {
  if (depth > 6) return "[MAX_DEPTH]";
  if (typeof input === "string") {
    return input.replace(CPF_REGEX, "***.$2.$3-**");
  }
  if (Array.isArray(input)) {
    return input.slice(0, 50).map((item) => sanitizeForLgpd(item, depth + 1));
  }
  if (input && typeof input === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      out[k] = REDACT_KEYS.test(k)
        ? "[REDACTED_LGPD]"
        : sanitizeForLgpd(v, depth + 1);
    }
    return out;
  }
  return input;
}

// Em múltiplas instâncias, persistir em tabela Postgres/Redis.
const recentFingerprints = new Map<string, { count: number; expiresAt: number }>();
const DEDUP_WINDOW_MS = 5 * 60 * 1000;

export function shouldDispatchSupportEmail(fingerprintSource: {
  feature: string;
  screen: string;
  errorCode: string;
  topFrame: string;
}): { send: boolean; fingerprint: string; suppressedCount: number } {
  const fingerprint = crypto
    .createHash("sha256")
    .update(JSON.stringify(fingerprintSource))
    .digest("hex")
    .slice(0, 16);

  const now = Date.now();
  const existing = recentFingerprints.get(fingerprint);
  if (existing && existing.expiresAt > now) {
    existing.count += 1;
    return { send: false, fingerprint, suppressedCount: existing.count };
  }

  recentFingerprints.set(fingerprint, {
    count: 1,
    expiresAt: now + DEDUP_WINDOW_MS,
  });
  return { send: true, fingerprint, suppressedCount: 0 };
}
```

## 7. Como Validar Falhas de Frontend e Backend na Fase 3

- **Mocks Playwright (`[mocked-500]`, `[timeout]`, `[offline]`):** validam a
  camada de captura do **frontend**, UX amigável, ausência de stack trace e
  envio do relato pelo cliente.
- **Falha real controlada no backend:** para comprovar `AsyncLocalStorage` e o
  rastreamento real das tabelas acessadas no servidor, execute ao menos um
  cenário com payload sintético inválido ou erro controlado em homologação (sem
  afetar dados reais).
