-- Rollback 0065_profile_action_dashboards.sql
DROP FUNCTION IF EXISTS public.get_profile_dashboard_data(uuid[], text, uuid, text);
DROP TABLE IF EXISTS public.crmv2_sales_targets;
DROP TABLE IF EXISTS public.crmv2_meetings;
DROP TABLE IF EXISTS public.crmv2_brand_assignments;
DROP FUNCTION IF EXISTS public.trg_fn_brand_assignments_normalize();
DROP FUNCTION IF EXISTS public.can_manage_brand_assignments(uuid);
DROP FUNCTION IF EXISTS public.is_commercial_executive(uuid);
DROP FUNCTION IF EXISTS public.normalize_brand_name(text);

ALTER TABLE public.deals
  DROP COLUMN IF EXISTS approval_notes,
  DROP COLUMN IF EXISTS approved_at,
  DROP COLUMN IF EXISTS approved_by,
  DROP COLUMN IF EXISTS approval_status;

ALTER TABLE public.conversations
  DROP COLUMN IF EXISTS ai_handoff_reason,
  DROP COLUMN IF EXISTS handoff_required;
