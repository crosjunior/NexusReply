-- 0043_security_hardening_rls_and_rpcs.sql
-- Etapa 0: Blindagem de seguranca (SECURITY DEFINER RPCs, search_path, pg_trgm, RLS InitPlan e policies sobrepostas)
-- Zero-downtime / sem impacto funcional para usuarios autenticados e backend service_role.

-- 1. Remover overload obsoleto e nao utilizado de search_knowledge (assinatura antiga com parametros invertidos)
DROP FUNCTION IF EXISTS public.search_knowledge(uuid, uuid[], text, integer);

-- 2. Otimizar is_member(ws uuid) para InitPlan ((select auth.uid())) e restringir a authenticated + service_role
CREATE OR REPLACE FUNCTION public.is_member(ws uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.workspace_members
    WHERE workspace_id = ws
      AND user_id = (SELECT auth.uid())
  );
$$;

REVOKE ALL ON FUNCTION public.is_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_member(uuid) TO authenticated, service_role;

-- 3. Revogar EXECUTE de PUBLIC, anon e authenticated em todas as funcoes SECURITY DEFINER internas/trigger/RAG
--    (triggers continuam disparando normalmente; chamadas server-side usam service_role via admin())
REVOKE ALL ON FUNCTION public.search_knowledge(uuid, text, uuid[], integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_knowledge(uuid, text, uuid[], integer) TO service_role;

REVOKE ALL ON FUNCTION public.search_knowledge_hybrid(uuid, text, uuid[], extensions.vector, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_knowledge_hybrid(uuid, text, uuid[], extensions.vector, integer) TO service_role;

REVOKE ALL ON FUNCTION public.cms_bump_cache_version() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cms_bump_cache_version() TO service_role;

REVOKE ALL ON FUNCTION public.enforce_knowledge_documents_limit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_knowledge_documents_limit() TO service_role;

REVOKE ALL ON FUNCTION public.generate_unique_company_slug(text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_unique_company_slug(text, uuid, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO service_role;

REVOKE ALL ON FUNCTION public.registrar_clique_link(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_clique_link(uuid, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.registrar_envio_link(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_envio_link(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rls_auto_enable() TO service_role;

REVOKE ALL ON FUNCTION public.trg_assign_group_slug() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trg_assign_group_slug() TO service_role;

REVOKE ALL ON FUNCTION public.trg_assign_workspace_slug() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trg_assign_workspace_slug() TO service_role;

-- 4. Revogar acesso publico a funcoes internas do worker/rate-limit e fixar search_path em todas as funcoes mutaveis
REVOKE ALL ON FUNCTION public.acquire_lock(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_lock(text, integer) TO service_role;

REVOKE ALL ON FUNCTION public.release_lock(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_lock(text) TO service_role;

REVOKE ALL ON FUNCTION public.claim_jobs(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_jobs(integer) TO service_role;

REVOKE ALL ON FUNCTION public.consume_rate(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_rate(uuid, integer) TO service_role;

REVOKE ALL ON FUNCTION public.increment_flow_runs(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_flow_runs(uuid) TO service_role;

ALTER FUNCTION public.acquire_lock(text, integer) SET search_path = public;
ALTER FUNCTION public.release_lock(text) SET search_path = public;
ALTER FUNCTION public.claim_jobs(integer) SET search_path = public;
ALTER FUNCTION public.cms_touch_empreendimento() SET search_path = public;
ALTER FUNCTION public.consume_rate(uuid, integer) SET search_path = public;
ALTER FUNCTION public.get_pilot_kpis(uuid, timestamptz, timestamptz, text, uuid) SET search_path = public;
ALTER FUNCTION public.increment_flow_runs(uuid) SET search_path = public;
ALTER FUNCTION public.normalize_company_slug(text) SET search_path = public;

-- 5. Mover pg_trgm do schema public para extensions
CREATE SCHEMA IF NOT EXISTS extensions;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_extension e
    JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'pg_trgm' AND n.nspname = 'public'
  ) THEN
    ALTER EXTENSION pg_trgm SET SCHEMA extensions;
  END IF;
END $$;

-- 6. Corrigir auth_rls_initplan (6 policies) + consolidar policies permissivas duplicadas (7 pares)

-- 6a. user_profiles (consolida self_select + self_upsert e aplica (select auth.uid()))
DROP POLICY IF EXISTS user_profiles_self_select ON public.user_profiles;
DROP POLICY IF EXISTS user_profiles_self_upsert ON public.user_profiles;
DROP POLICY IF EXISTS user_profiles_self_all ON public.user_profiles;
CREATE POLICY user_profiles_self_all ON public.user_profiles
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- 6b. workspace_group_admins
DROP POLICY IF EXISTS wga_select ON public.workspace_group_admins;
CREATE POLICY wga_select ON public.workspace_group_admins
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- 6c. workspace_group_companies
DROP POLICY IF EXISTS wgc_select ON public.workspace_group_companies;
CREATE POLICY wgc_select ON public.workspace_group_companies
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.workspace_group_admins a
      WHERE a.group_id = workspace_group_companies.group_id
        AND a.user_id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1 FROM public.workspace_members m
      WHERE m.workspace_id = workspace_group_companies.workspace_id
        AND m.user_id = (SELECT auth.uid())
    )
  );

-- 6d. workspace_groups
DROP POLICY IF EXISTS wg_admin_select ON public.workspace_groups;
CREATE POLICY wg_admin_select ON public.workspace_groups
  FOR SELECT TO authenticated
  USING (
    owner_user_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.workspace_group_admins a
      WHERE a.group_id = workspace_groups.id
        AND a.user_id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1
      FROM public.workspace_group_companies c
      JOIN public.workspace_members m ON m.workspace_id = c.workspace_id
      WHERE c.group_id = workspace_groups.id
        AND m.user_id = (SELECT auth.uid())
    )
  );

-- 6e. workspaces
DROP POLICY IF EXISTS ws_select ON public.workspaces;
CREATE POLICY ws_select ON public.workspaces
  FOR SELECT TO authenticated
  USING (public.is_member(id));

DROP POLICY IF EXISTS ws_update ON public.workspaces;
CREATE POLICY ws_update ON public.workspaces
  FOR UPDATE TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (owner_id = (SELECT auth.uid()));

-- 6f. institutional_landings (elimina sobreposicao de policies permissivas para anon e authenticated)
DROP POLICY IF EXISTS institutional_landings_member ON public.institutional_landings;
DROP POLICY IF EXISTS institutional_landings_public_read ON public.institutional_landings;
DROP POLICY IF EXISTS institutional_landings_anon_select ON public.institutional_landings;
DROP POLICY IF EXISTS institutional_landings_auth_select ON public.institutional_landings;
DROP POLICY IF EXISTS institutional_landings_member_insert ON public.institutional_landings;
DROP POLICY IF EXISTS institutional_landings_member_update ON public.institutional_landings;
DROP POLICY IF EXISTS institutional_landings_member_delete ON public.institutional_landings;

CREATE POLICY institutional_landings_anon_select ON public.institutional_landings
  FOR SELECT TO anon
  USING (is_published = true);

CREATE POLICY institutional_landings_auth_select ON public.institutional_landings
  FOR SELECT TO authenticated
  USING (is_published = true OR public.is_member(workspace_id));

CREATE POLICY institutional_landings_member_insert ON public.institutional_landings
  FOR INSERT TO authenticated
  WITH CHECK (public.is_member(workspace_id));

CREATE POLICY institutional_landings_member_update ON public.institutional_landings
  FOR UPDATE TO authenticated
  USING (public.is_member(workspace_id))
  WITH CHECK (public.is_member(workspace_id));

CREATE POLICY institutional_landings_member_delete ON public.institutional_landings
  FOR DELETE TO authenticated
  USING (public.is_member(workspace_id));

-- 6g. map_floors
DROP POLICY IF EXISTS map_floors_member ON public.map_floors;
DROP POLICY IF EXISTS map_floors_public_read ON public.map_floors;
DROP POLICY IF EXISTS map_floors_anon_select ON public.map_floors;
DROP POLICY IF EXISTS map_floors_auth_select ON public.map_floors;
DROP POLICY IF EXISTS map_floors_member_insert ON public.map_floors;
DROP POLICY IF EXISTS map_floors_member_update ON public.map_floors;
DROP POLICY IF EXISTS map_floors_member_delete ON public.map_floors;

CREATE POLICY map_floors_anon_select ON public.map_floors
  FOR SELECT TO anon
  USING (is_published = true);

CREATE POLICY map_floors_auth_select ON public.map_floors
  FOR SELECT TO authenticated
  USING (is_published = true OR public.is_member(workspace_id));

CREATE POLICY map_floors_member_insert ON public.map_floors
  FOR INSERT TO authenticated
  WITH CHECK (public.is_member(workspace_id));

CREATE POLICY map_floors_member_update ON public.map_floors
  FOR UPDATE TO authenticated
  USING (public.is_member(workspace_id))
  WITH CHECK (public.is_member(workspace_id));

CREATE POLICY map_floors_member_delete ON public.map_floors
  FOR DELETE TO authenticated
  USING (public.is_member(workspace_id));

-- 6h. map_units
DROP POLICY IF EXISTS map_units_member ON public.map_units;
DROP POLICY IF EXISTS map_units_public_read ON public.map_units;
DROP POLICY IF EXISTS map_units_anon_select ON public.map_units;
DROP POLICY IF EXISTS map_units_auth_select ON public.map_units;
DROP POLICY IF EXISTS map_units_member_insert ON public.map_units;
DROP POLICY IF EXISTS map_units_member_update ON public.map_units;
DROP POLICY IF EXISTS map_units_member_delete ON public.map_units;

CREATE POLICY map_units_anon_select ON public.map_units
  FOR SELECT TO anon
  USING (
    EXISTS (
      SELECT 1 FROM public.map_floors f
      WHERE f.id = map_units.floor_id
        AND f.workspace_id = map_units.workspace_id
        AND f.is_published = true
    )
  );

CREATE POLICY map_units_auth_select ON public.map_units
  FOR SELECT TO authenticated
  USING (
    public.is_member(workspace_id)
    OR EXISTS (
      SELECT 1 FROM public.map_floors f
      WHERE f.id = map_units.floor_id
        AND f.workspace_id = map_units.workspace_id
        AND f.is_published = true
    )
  );

CREATE POLICY map_units_member_insert ON public.map_units
  FOR INSERT TO authenticated
  WITH CHECK (public.is_member(workspace_id));

CREATE POLICY map_units_member_update ON public.map_units
  FOR UPDATE TO authenticated
  USING (public.is_member(workspace_id))
  WITH CHECK (public.is_member(workspace_id));

CREATE POLICY map_units_member_delete ON public.map_units
  FOR DELETE TO authenticated
  USING (public.is_member(workspace_id));
