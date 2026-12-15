-- Rollback 0048
DROP TABLE IF EXISTS public.ticket_categories;

ALTER TABLE public.message_templates
  DROP CONSTRAINT IF EXISTS message_templates_channel_check;

ALTER TABLE public.message_templates
  ADD CONSTRAINT message_templates_channel_check
  CHECK (channel = ANY (ARRAY['all'::text, 'whatsapp'::text, 'instagram'::text]));
