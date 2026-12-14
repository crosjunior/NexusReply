# Resultado P12 — Chatbot do Site, Ponte para WhatsApp e API Pública de Leads

- **Branch:** `feat/evolucao-p12-webchat-leads` (base `78b1dff`)
- **Migration:** `supabase/migrations/0036_webchat_and_public_leads.sql` (+ `.rollback.sql`):
  - Alteração aprovada pelo usuário (regra P0): `contacts_channel_check` (`instagram|whatsapp|manual|site`) e `conversations_channel_check` (`instagram|whatsapp|site`).
  - Tabelas aditivas com RLS `public.is_member(workspace_id)`: `workspace_public_keys`, `webchat_configs`, `site_whatsapp_bridges`, `public_rate_buckets` + RPC `consume_public_rate(text, int)` (`security definer`, sem FK em `ig_accounts`).
- **`.env.example`:** `RECAPTCHA_V3_SITE_KEY=` e `RECAPTCHA_V3_SECRET_KEY=` opcionais e vazias.

## Entregas
1. **API pública de leads (`POST /api/public/leads` + `src/lib/webchat/public-leads.ts`):** chave pública por workspace, CORS estrito (`allowed_origins`), rate limit 429 via `consume_public_rate`, reCAPTCHA v3 server-side (403 se inválido), Zod com `lgpdConsent: true`, upsert de contato `channel='site'`, criação de conversa, `ensureAutoDealForContact` e `contact_created`.
2. **Widget & Chat do Site:** `GET /widget.js`, `/widget/chat` (`WebchatIframeClient.tsx`), `/api/public/webchat/{config,message,bridge}`, `site-agent-reply.ts` (reusa agente, respeita pausa/opt-out, remove tags ocultas). `src/proxy.ts` libera SOMENTE `/widget.js` e `/widget/chat`.
3. **Ponte WhatsApp (`process-event.ts`):** `tryConsumeSiteWhatsappBridge` em `try/catch` só age com código `[REF:XXXXXX]` válido do mesmo workspace.
4. **Canal `'site'` sem fallback Instagram:** tratado explicitamente em `actions.ts`, `effects.ts`, `types.ts`, `Inbox.tsx` e `reports/page.tsx`.
5. **UI interna:** `WebchatConnectionCard.tsx` + `webchat-actions.ts` em `/app/settings` (chave, CORS, tema, ponte WA e snippet).

## Portão de verificação
- `npx tsc --noEmit`: 0 erros
- `npm test`: 39 arquivos / 260 testes passed / 0 falhas (`multi-company-guard` e `public-leads.test.ts` OK)
- `npm run build`: OK (69 rotas + Proxy + `dist/worker.mjs`)
- `.next/static`: 64 arquivos / 2391.69 KB | `dist/worker.mjs`: 2079.62 KB
- `npm run test:e2e:public`: validado antes do commit
