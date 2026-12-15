-- 0045_dashboard_reports_rpcs_and_messages_channel.rollback.sql
DROP FUNCTION IF EXISTS public.get_reports_summary(uuid[], timestamptz);
DROP FUNCTION IF EXISTS public.get_dashboard_summary(uuid[], timestamptz, boolean);
DROP TRIGGER IF EXISTS trg_messages_sync_channel ON public.messages;
DROP FUNCTION IF EXISTS public.trg_messages_sync_channel();
DROP INDEX IF EXISTS public.idx_messages_ws_channel_created;
