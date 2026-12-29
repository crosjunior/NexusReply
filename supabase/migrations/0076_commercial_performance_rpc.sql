-- =====================================================================
-- NexusCRM — Migration 0076: Performance comercial, Ranking de Executivos
-- e evolução do funil (tempo médio/mediano e conversão) com RBAC estrito.
-- =====================================================================

create index if not exists idx_deals_ws_owner_stage
  on public.deals (workspace_id, owner_user_id, stage_id)
  where deleted_at is null;

create index if not exists idx_activities_ws_owner_open_due
  on public.activities (workspace_id, owner_user_id, due_at)
  where completed_at is null;

create or replace function public.get_commercial_performance_report(
  p_workspace_ids uuid[],
  p_user_id       uuid,
  p_role          text,
  p_from          timestamptz,
  p_to            timestamptz,
  p_pipeline_id   uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role             text := lower(coalesce(trim(p_role), 'atendente'));
  v_scope_mode       text := 'self';
  v_allowed_users    uuid[];
  v_ranking          jsonb := '[]'::jsonb;
  v_status_breakdown jsonb := '{}'::jsonb;
  v_funnel_evolution jsonb := '[]'::jsonb;
  v_max_median_days  numeric := -1;
begin
  if v_role in ('administrador', 'admin', 'owner', 'diretor', 'director') then
    v_scope_mode := 'all';
  elsif v_role in ('commercial_manager', 'gestor', 'supervisor', 'coordenador') then
    v_scope_mode := 'team';
    select coalesce(array_agg(distinct u), array[p_user_id])
      into v_allowed_users
      from (
        select p_user_id as u
        union
        select up.user_id as u
          from public.user_profiles up
         where up.manager_user_id = p_user_id
        union
        select wm.user_id as u
          from public.workspace_members wm
         where wm.workspace_id = any(p_workspace_ids)
           and wm.status = 'active'
           and wm.user_id = p_user_id
      ) s;
  else
    v_scope_mode := 'self';
    v_allowed_users := array[p_user_id];
  end if;

  -- Ranking por executivo
  with members_in_scope as (
    select distinct on (wm.user_id)
      wm.user_id,
      coalesce(nullif(up.full_name, ''), nullif(wm.display_name, ''), wm.email, 'Profissional') as name,
      up.avatar_url,
      coalesce(nullif(up.job_title, ''), wm.job_title) as job_title
    from public.workspace_members wm
    left join public.user_profiles up on up.user_id = wm.user_id
    where wm.workspace_id = any(p_workspace_ids)
      and wm.status = 'active'
      and (
        v_scope_mode = 'all'
        or wm.user_id = any(v_allowed_users)
      )
    order by wm.user_id, wm.created_at asc
  ),
  deal_stats as (
    select
      d.owner_user_id as user_id,
      count(*) filter (where d.status = 'won')::int as signed_contracts,
      count(*) filter (where d.status = 'open')::int as open_deals,
      count(*) filter (where d.status = 'lost')::int as lost_deals,
      coalesce(sum(d.value) filter (where d.status = 'won'), 0)::numeric(14,2) as won_value,
      coalesce(sum(d.value) filter (where d.status = 'open'), 0)::numeric(14,2) as open_value,
      count(*)::int as total_deals,
      coalesce(
        round(avg(extract(epoch from (coalesce(d.closed_at, d.updated_at) - d.created_at)) / 86400.0) filter (where d.status = 'won')::numeric, 1),
        0
      ) as avg_cycle_days
    from public.deals d
    where d.workspace_id = any(p_workspace_ids)
      and d.deleted_at is null
      and d.created_at >= p_from
      and d.created_at <= p_to
      and (p_pipeline_id is null or d.pipeline_id = p_pipeline_id)
      and d.owner_user_id is not null
      and (v_scope_mode = 'all' or d.owner_user_id = any(v_allowed_users))
    group by d.owner_user_id
  ),
  prospect_stats as (
    select
      a.owner_user_id as user_id,
      count(*)::int as prospecting_count
    from public.activities a
    where a.workspace_id = any(p_workspace_ids)
      and a.type in ('call', 'meeting', 'message', 'email')
      and a.created_at >= p_from
      and a.created_at <= p_to
      and a.owner_user_id is not null
      and (v_scope_mode = 'all' or a.owner_user_id = any(v_allowed_users))
    group by a.owner_user_id
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'user_id', m.user_id,
        'name', m.name,
        'avatar_url', m.avatar_url,
        'job_title', m.job_title,
        'signed_contracts', coalesce(ds.signed_contracts, 0),
        'prospecting_count', coalesce(ps.prospecting_count, 0),
        'open_deals', coalesce(ds.open_deals, 0),
        'lost_deals', coalesce(ds.lost_deals, 0),
        'won_value', coalesce(ds.won_value, 0),
        'open_value', coalesce(ds.open_value, 0),
        'avg_cycle_days', coalesce(ds.avg_cycle_days, 0),
        'conversion_pct', case
          when coalesce(ds.total_deals, 0) > 0
            then round((coalesce(ds.signed_contracts, 0)::numeric / ds.total_deals::numeric) * 100, 1)
          else 0
        end
      )
      order by coalesce(ds.signed_contracts, 0) desc,
               coalesce(ds.won_value, 0) desc,
               coalesce(ps.prospecting_count, 0) desc,
               m.name asc
    ),
    '[]'::jsonb
  )
  into v_ranking
  from members_in_scope m
  left join deal_stats ds on ds.user_id = m.user_id
  left join prospect_stats ps on ps.user_id = m.user_id;

  -- Status breakdown
  select jsonb_build_object(
    'open_count', coalesce(count(*) filter (where d.status = 'open'), 0),
    'open_value', coalesce(sum(d.value) filter (where d.status = 'open'), 0),
    'won_count', coalesce(count(*) filter (where d.status = 'won'), 0),
    'won_value', coalesce(sum(d.value) filter (where d.status = 'won'), 0),
    'lost_count', coalesce(count(*) filter (where d.status = 'lost'), 0),
    'lost_value', coalesce(sum(d.value) filter (where d.status = 'lost'), 0),
    'total_count', count(*)
  )
  into v_status_breakdown
  from public.deals d
  where d.workspace_id = any(p_workspace_ids)
    and d.deleted_at is null
    and d.created_at >= p_from
    and d.created_at <= p_to
    and (p_pipeline_id is null or d.pipeline_id = p_pipeline_id)
    and (v_scope_mode = 'all' or d.owner_user_id = any(v_allowed_users));

  -- Evolução do funil (tempo médio, mediana e conversão etapa->etapa)
  with scoped_deals as (
    select d.id, d.stage_id, d.status, d.value, d.stage_entered_at
      from public.deals d
     where d.workspace_id = any(p_workspace_ids)
       and d.deleted_at is null
       and d.created_at >= p_from
       and d.created_at <= p_to
       and (p_pipeline_id is null or d.pipeline_id = p_pipeline_id)
       and (v_scope_mode = 'all' or d.owner_user_id = any(v_allowed_users))
  ),
  history_durations as (
    select
      h.to_stage_id as stage_id,
      extract(epoch from (
        coalesce(
          lead(h.created_at) over (partition by h.deal_id order by h.created_at asc),
          now()
        ) - h.created_at
      )) / 86400.0 as days_in_stage
    from public.deal_stage_history h
    inner join scoped_deals sd on sd.id = h.deal_id
    where h.to_stage_id is not null
  ),
  stage_dur_agg as (
    select
      stage_id,
      count(*)::int as entered_count,
      round(avg(greatest(days_in_stage, 0))::numeric, 1) as avg_days,
      round((percentile_cont(0.5) within group (order by greatest(days_in_stage, 0)))::numeric, 1) as median_days
    from history_durations
    group by stage_id
  ),
  current_stage_agg as (
    select
      stage_id,
      count(*)::int as current_count,
      coalesce(sum(value), 0)::numeric(14,2) as current_value
    from scoped_deals
    group by stage_id
  ),
  stages_ordered as (
    select
      ps.id,
      ps.name,
      ps.color,
      ps.position,
      ps.is_won,
      ps.is_lost,
      coalesce(sda.entered_count, csa.current_count, 0) as entered_count,
      coalesce(csa.current_count, 0) as current_count,
      coalesce(csa.current_value, 0) as current_value,
      coalesce(sda.avg_days, 0) as avg_days,
      coalesce(sda.median_days, 0) as median_days
    from public.pipeline_stages ps
    inner join public.pipelines pl on pl.id = ps.pipeline_id
    left join stage_dur_agg sda on sda.stage_id = ps.id
    left join current_stage_agg csa on csa.stage_id = ps.id
    where pl.workspace_id = any(p_workspace_ids)
      and (p_pipeline_id is null or pl.id = p_pipeline_id)
    order by pl.created_at asc, ps.position asc
  ),
  with_next as (
    select
      so.*,
      lead(so.entered_count) over (order by so.position asc) as next_entered_count,
      max(so.median_days) filter (where not coalesce(so.is_won, false) and not coalesce(so.is_lost, false)) over () as max_med
    from stages_ordered so
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'stage_id', wn.id,
        'name', wn.name,
        'color', coalesce(wn.color, '#3B82F6'),
        'position', wn.position,
        'is_won', coalesce(wn.is_won, false),
        'is_lost', coalesce(wn.is_lost, false),
        'entered_count', wn.entered_count,
        'current_count', wn.current_count,
        'current_value', wn.current_value,
        'avg_days', wn.avg_days,
        'median_days', wn.median_days,
        'conversion_to_next_pct', case
          when wn.next_entered_count is not null and wn.entered_count > 0
            then least(100, round((wn.next_entered_count::numeric / wn.entered_count::numeric) * 100, 1))
          else null
        end,
        'is_bottleneck', (
          not coalesce(wn.is_won, false)
          and not coalesce(wn.is_lost, false)
          and coalesce(wn.max_med, 0) > 0
          and wn.median_days = wn.max_med
        )
      )
      order by wn.position asc
    ),
    '[]'::jsonb
  )
  into v_funnel_evolution
  from with_next wn;

  return jsonb_build_object(
    'scope_mode', v_scope_mode,
    'ranking', v_ranking,
    'status_breakdown', v_status_breakdown,
    'funnel_evolution', v_funnel_evolution
  );
end;
$$;

revoke all on function public.get_commercial_performance_report(uuid[], uuid, text, timestamptz, timestamptz, uuid) from public;
grant execute on function public.get_commercial_performance_report(uuid[], uuid, text, timestamptz, timestamptz, uuid) to service_role;
