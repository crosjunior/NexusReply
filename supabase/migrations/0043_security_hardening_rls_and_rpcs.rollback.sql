-- 0043_security_hardening_rls_and_rpcs.rollback.sql
-- Reverte apenas alteracoes de policy se necessario (nao reabre privilegios inseguros de anon).
DROP POLICY IF EXISTS user_profiles_self_all ON public.user_profiles;
CREATE POLICY user_profiles_self_select ON public.user_profiles
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY user_profiles_self_upsert ON public.user_profiles
  FOR ALL TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
