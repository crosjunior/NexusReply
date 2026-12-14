-- Rollback da Migration 0035: Índices concorrentes do Piloto (P10)
-- Executar fora de bloco transacional.

drop index concurrently if exists public.idx_messages_ws_dir_src_created;
drop index concurrently if exists public.idx_conversations_ws_created;
