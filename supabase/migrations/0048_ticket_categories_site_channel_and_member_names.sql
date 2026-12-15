-- Migration 0048:
-- 1) Tabela ticket_categories (categorias pre-cadastradas de chamados por workspace)
-- 2) Expandir CHECK constraint de message_templates.channel para aceitar 'site'
-- 3) Backfill de workspace_members.display_name a partir de user_profiles.full_name
--    e atualizacao de queues.responsible_name que estavam com email.

SET lock_timeout = '5s';

-- ============================================================================
-- 1. Tabela public.ticket_categories
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ticket_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  color text NOT NULL DEFAULT '#3B82F6',
  default_queue_id uuid REFERENCES public.queues(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ticket_categories_ws_name_unique
  ON public.ticket_categories (workspace_id, lower(btrim(name)));

CREATE INDEX IF NOT EXISTS idx_ticket_categories_ws_active
  ON public.ticket_categories (workspace_id, is_active, sort_order, name);

CREATE INDEX IF NOT EXISTS idx_ticket_categories_default_queue_fk
  ON public.ticket_categories (default_queue_id);

ALTER TABLE public.ticket_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ticket_categories_member_select ON public.ticket_categories;
CREATE POLICY ticket_categories_member_select
  ON public.ticket_categories
  FOR SELECT
  TO authenticated
  USING (public.is_member(workspace_id));

-- ============================================================================
-- 2. Permitir canal 'site' em message_templates
-- ============================================================================
ALTER TABLE public.message_templates
  DROP CONSTRAINT IF EXISTS message_templates_channel_check;

ALTER TABLE public.message_templates
  ADD CONSTRAINT message_templates_channel_check
  CHECK (channel = ANY (ARRAY['all'::text, 'whatsapp'::text, 'instagram'::text, 'site'::text]));

-- ============================================================================
-- 3. Backfill de nomes completos em workspace_members e queues
-- ============================================================================
UPDATE public.workspace_members wm
SET display_name = btrim(up.full_name)
FROM public.user_profiles up
WHERE up.user_id = wm.user_id
  AND up.full_name IS NOT NULL
  AND btrim(up.full_name) <> ''
  AND (wm.display_name IS NULL OR btrim(wm.display_name) = '' OR wm.display_name LIKE '%@%');

UPDATE public.queues q
SET responsible_name = btrim(up.full_name)
FROM public.user_profiles up
WHERE q.responsible_user_id = up.user_id
  AND up.full_name IS NOT NULL
  AND btrim(up.full_name) <> ''
  AND (q.responsible_name IS NULL OR btrim(q.responsible_name) = '' OR q.responsible_name LIKE '%@%');
