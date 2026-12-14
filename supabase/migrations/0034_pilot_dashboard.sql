-- =====================================================================
-- NexusReply — Migration 0034: Dashboard e KPIs do Piloto (P10)
-- 100% aditiva, somente leitura nas tabelas existentes, sem alterar
-- enums, checks ou policies existentes.
-- =====================================================================

-- 1. Configuração do piloto por workspace (data de início e metas)
create table if not exists public.pilot_configs (
  workspace_id     uuid primary key references public.workspaces(id) on delete cascade,
  pilot_start_date date not null default current_date,
  goals            jsonb not null default '{}'::jsonb,
  updated_by       uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

alter table public.pilot_configs enable row level security;

drop policy if exists "pilot_configs_member" on public.pilot_configs;
create policy "pilot_configs_member" on public.pilot_configs
  for all using (public.is_member(workspace_id))
  with check (public.is_member(workspace_id));

-- 2. Função agregada no banco para KPIs do piloto (máx. 90 dias por chamada)
create or replace function public.get_pilot_kpis(
  p_workspace_id uuid,
  p_start        timestamptz,
  p_end          timestamptz,
  p_channel      text default null,
  p_owner_id     uuid default null
)
returns jsonb
language plpgsql
stable
as $$
declare
  v_end             timestamptz := coalesce(p_end, now());
  v_start           timestamptz := greatest(coalesce(p_start, v_end - interval '30 days'), v_end - interval '90 days');
  v_channel         text := nullif(trim(coalesce(p_channel, '')), '');
  v_min_score       int := 70;
  v_first_response  jsonb;
  v_leads           jsonb;
  v_meetings        jsonb;
  v_funnel          jsonb;
  v_agents          jsonb;
  v_ai              jsonb;
  v_weekly          jsonb;
  v_proactive_sent  int := 0;
begin
  if auth.uid() is not null and not public.is_member(p_workspace_id) then
    raise exception 'Acesso negado ao workspace informado';
  end if;

  if v_channel = 'all' then
    v_channel := null;
  end if;

  if to_regclass('public.qualification_configs') is not null then
    select coalesce(min_handoff_score, 70)
      into v_min_score
      from public.qualification_configs
     where workspace_id = p_workspace_id
     limit 1;
    v_min_score := coalesce(v_min_score, 70);
  end if;

  -- 1. Tempo de primeira resposta (bot e humano separados; mediana e p90 em segundos)
  with scoped_convs as (
    select c.id
      from public.conversations c
     where c.workspace_id = p_workspace_id
       and c.created_at >= v_start
       and c.created_at <= v_end
       and (v_channel is null or c.channel = v_channel)
       and (p_owner_id is null or c.assigned_to = p_owner_id)
  ),
  first_in as (
    select m.conversation_id, min(m.created_at) as first_in_at
      from public.messages m
      join scoped_convs sc on sc.id = m.conversation_id
     where m.workspace_id = p_workspace_id
       and m.direction = 'in'
     group by m.conversation_id
  ),
  first_out as (
    select
      fi.conversation_id,
      fi.first_in_at,
      min(m.created_at) filter (where m.source = 'bot' and m.created_at >= fi.first_in_at) as first_bot_at,
      min(m.created_at) filter (where m.source = 'agent' and m.created_at >= fi.first_in_at) as first_human_at
    from first_in fi
    left join public.messages m
      on m.conversation_id = fi.conversation_id
     and m.workspace_id = p_workspace_id
     and m.direction = 'out'
     and m.source in ('bot', 'agent')
    group by fi.conversation_id, fi.first_in_at
  ),
  diffs as (
    select
      extract(epoch from (first_bot_at - first_in_at)) as bot_sec,
      extract(epoch from (first_human_at - first_in_at)) as human_sec
    from first_out
  )
  select jsonb_build_object(
    'bot_median_sec',   round(cast(percentile_cont(0.5) within group (order by bot_sec) filter (where bot_sec is not null) as numeric), 1),
    'bot_p90_sec',      round(cast(percentile_cont(0.9) within group (order by bot_sec) filter (where bot_sec is not null) as numeric), 1),
    'bot_samples',      count(bot_sec),
    'human_median_sec', round(cast(percentile_cont(0.5) within group (order by human_sec) filter (where human_sec is not null) as numeric), 1),
    'human_p90_sec',    round(cast(percentile_cont(0.9) within group (order by human_sec) filter (where human_sec is not null) as numeric), 1),
    'human_samples',    count(human_sec)
  )
  into v_first_response
  from diffs;

  -- 2. Leads novos, qualificados e taxa de qualificação
  with scoped_leads as (
    select ct.id
      from public.contacts ct
     where ct.workspace_id = p_workspace_id
       and ct.created_at >= v_start
       and ct.created_at <= v_end
       and ct.deleted_at is null
       and (v_channel is null or ct.channel = v_channel)
       and (p_owner_id is null or ct.owner_user_id = p_owner_id)
  ),
  qualified as (
    select distinct sl.id
      from scoped_leads sl
     where exists (
       select 1
         from public.qualification_responses qr
        where qr.workspace_id = p_workspace_id
          and qr.contact_id = sl.id
          and qr.score >= v_min_score
     )
     or exists (
       select 1
         from public.deals d
        where d.workspace_id = p_workspace_id
          and d.contact_id = sl.id
          and d.deleted_at is null
          and d.qualification_score is not null
          and d.qualification_score >= v_min_score
     )
  )
  select jsonb_build_object(
    'new_leads',              (select count(*) from scoped_leads),
    'qualified_leads',        (select count(*) from qualified),
    'qualification_rate_pct', case
      when (select count(*) from scoped_leads) = 0 then 0
      else round(((select count(*) from qualified)::numeric / (select count(*) from scoped_leads)::numeric) * 100, 1)
    end
  )
  into v_leads;

  -- 3. Reuniões marcadas, realizadas e no-show
  with scoped_appts as (
    select a.id, a.status, a.attendance_status
      from public.appointments a
      left join public.contacts ct on ct.id = a.contact_id
     where a.workspace_id = p_workspace_id
       and a.start_time >= v_start
       and a.start_time <= v_end
       and (v_channel is null or ct.channel = v_channel)
       and (p_owner_id is null or a.user_id = p_owner_id)
  )
  select jsonb_build_object(
    'scheduled',           count(*) filter (where status <> 'cancelled'),
    'completed',           count(*) filter (where attendance_status = 'completed'),
    'no_show',             count(*) filter (where attendance_status = 'no_show'),
    'cancelled',           count(*) filter (where status = 'cancelled'),
    'completion_rate_pct', case
      when count(*) filter (where status <> 'cancelled') = 0 then 0
      else round((count(*) filter (where attendance_status = 'completed')::numeric / count(*) filter (where status <> 'cancelled')::numeric) * 100, 1)
    end,
    'no_show_rate_pct', case
      when count(*) filter (where status <> 'cancelled') = 0 then 0
      else round((count(*) filter (where attendance_status = 'no_show')::numeric / count(*) filter (where status <> 'cancelled')::numeric) * 100, 1)
    end
  )
  into v_meetings
  from scoped_appts;

  -- 4. Conversão por etapa e ganhos
  with scoped_deals as (
    select d.id, d.stage_id, d.status, coalesce(d.value, 0) as value
      from public.deals d
      left join public.contacts ct on ct.id = d.contact_id
     where d.workspace_id = p_workspace_id
       and d.deleted_at is null
       and d.created_at >= v_start
       and d.created_at <= v_end
       and (v_channel is null or ct.channel = v_channel)
       and (p_owner_id is null or d.owner_user_id = p_owner_id)
  ),
  stage_rows as (
    select
      ps.id as stage_id,
      ps.name,
      ps.color,
      ps.position,
      count(sd.id) as deal_count,
      coalesce(sum(sd.value), 0) as total_value
    from public.pipeline_stages ps
    left join scoped_deals sd on sd.stage_id = ps.id
    where ps.workspace_id = p_workspace_id
    group by ps.id, ps.name, ps.color, ps.position
    order by ps.position asc
  )
  select jsonb_build_object(
    'total_deals',         (select count(*) from scoped_deals),
    'open_count',          (select count(*) from scoped_deals where status = 'open'),
    'won_count',           (select count(*) from scoped_deals where status = 'won'),
    'lost_count',          (select count(*) from scoped_deals where status = 'lost'),
    'won_value',           (select coalesce(sum(value), 0) from scoped_deals where status = 'won'),
    'conversion_rate_pct', case
      when (select count(*) from scoped_deals) = 0 then 0
      else round(((select count(*) from scoped_deals where status = 'won')::numeric / (select count(*) from scoped_deals)::numeric) * 100, 1)
    end,
    'by_stage', coalesce((
      select jsonb_agg(jsonb_build_object(
        'stage_id', stage_id,
        'name', name,
        'color', color,
        'position', position,
        'count', deal_count,
        'value', total_value
      ))
      from stage_rows
      where deal_count > 0
    ), '[]'::jsonb)
  )
  into v_funnel;

  -- 5. Desempenho por atendente
  with members as (
    select
      wm.user_id,
      coalesce(nullif(trim(wm.display_name), ''), split_part(coalesce(wm.email, ''), '@', 1), 'Usuário') as name
    from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and (p_owner_id is null or wm.user_id = p_owner_id)
  ),
  conv_counts as (
    select c.assigned_to as user_id, count(*) as conversations
      from public.conversations c
     where c.workspace_id = p_workspace_id
       and c.created_at >= v_start
       and c.created_at <= v_end
       and c.assigned_to is not null
       and (v_channel is null or c.channel = v_channel)
     group by c.assigned_to
  ),
  deal_counts as (
    select
      d.owner_user_id as user_id,
      count(*) as deals_total,
      count(*) filter (where d.status = 'won') as deals_won,
      coalesce(sum(d.value) filter (where d.status = 'won'), 0) as won_value
    from public.deals d
    left join public.contacts ct on ct.id = d.contact_id
    where d.workspace_id = p_workspace_id
      and d.deleted_at is null
      and d.created_at >= v_start
      and d.created_at <= v_end
      and d.owner_user_id is not null
      and (v_channel is null or ct.channel = v_channel)
    group by d.owner_user_id
  ),
  appt_counts as (
    select
      a.user_id,
      count(*) filter (where a.status <> 'cancelled') as meetings_scheduled,
      count(*) filter (where a.attendance_status = 'completed') as meetings_completed
    from public.appointments a
    left join public.contacts ct on ct.id = a.contact_id
    where a.workspace_id = p_workspace_id
      and a.start_time >= v_start
      and a.start_time <= v_end
      and a.user_id is not null
      and (v_channel is null or ct.channel = v_channel)
    group by a.user_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id',            m.user_id,
    'name',               m.name,
    'conversations',      coalesce(cc.conversations, 0),
    'deals_total',        coalesce(dc.deals_total, 0),
    'deals_won',          coalesce(dc.deals_won, 0),
    'won_value',          coalesce(dc.won_value, 0),
    'meetings_scheduled', coalesce(ac.meetings_scheduled, 0),
    'meetings_completed', coalesce(ac.meetings_completed, 0)
  ) order by coalesce(dc.deals_won, 0) desc, coalesce(cc.conversations, 0) desc, m.name asc), '[]'::jsonb)
  into v_agents
  from members m
  left join conv_counts cc on cc.user_id = m.user_id
  left join deal_counts dc on dc.user_id = m.user_id
  left join appt_counts ac on ac.user_id = m.user_id;

  -- 6. Atividades da IA (mensagens bot, handoffs, proativos se P9 existir, custo tokens)
  if to_regclass('public.proactive_dispatches') is not null then
    execute 'select count(*)::int from public.proactive_dispatches where workspace_id = $1 and status = ''sent'' and coalesce(sent_at, created_at) >= $2 and coalesce(sent_at, created_at) <= $3'
       into v_proactive_sent
      using p_workspace_id, v_start, v_end;
  end if;

  select jsonb_build_object(
    'bot_messages', (
      select count(*)
        from public.messages m
        join public.conversations c on c.id = m.conversation_id
       where m.workspace_id = p_workspace_id
         and m.direction = 'out'
         and m.source = 'bot'
         and m.created_at >= v_start
         and m.created_at <= v_end
         and (v_channel is null or c.channel = v_channel)
         and (p_owner_id is null or c.assigned_to = p_owner_id)
    ),
    'handoffs', (
      select count(*)
        from public.conversations c
       where c.workspace_id = p_workspace_id
         and c.human_handoff = true
         and c.created_at >= v_start
         and c.created_at <= v_end
         and (v_channel is null or c.channel = v_channel)
         and (p_owner_id is null or c.assigned_to = p_owner_id)
    ),
    'proactive_sent', coalesce(v_proactive_sent, 0),
    'token_cost_usd', (
      select coalesce(round(sum(estimated_usd)::numeric, 4), 0)
        from public.ai_token_usage u
       where u.workspace_id = p_workspace_id
         and u.created_at >= v_start
         and u.created_at <= v_end
         and (v_channel is null or u.channel is null or u.channel = v_channel)
    )
  )
  into v_ai;

  -- 7. Evolução semanal
  with weeks as (
    select generate_series(
      date_trunc('week', v_start),
      date_trunc('week', v_end),
      interval '1 week'
    ) as week_start
  ),
  w_leads as (
    select
      date_trunc('week', ct.created_at) as wk,
      count(*) as new_leads,
      count(*) filter (where exists (
        select 1 from public.qualification_responses qr
         where qr.workspace_id = p_workspace_id
           and qr.contact_id = ct.id
           and qr.score >= v_min_score
      )) as qualified_leads
    from public.contacts ct
    where ct.workspace_id = p_workspace_id
      and ct.deleted_at is null
      and ct.created_at >= v_start
      and ct.created_at <= v_end
      and (v_channel is null or ct.channel = v_channel)
      and (p_owner_id is null or ct.owner_user_id = p_owner_id)
    group by 1
  ),
  w_meetings as (
    select
      date_trunc('week', a.start_time) as wk,
      count(*) filter (where a.status <> 'cancelled') as meetings_scheduled
    from public.appointments a
    left join public.contacts ct on ct.id = a.contact_id
    where a.workspace_id = p_workspace_id
      and a.start_time >= v_start
      and a.start_time <= v_end
      and (v_channel is null or ct.channel = v_channel)
      and (p_owner_id is null or a.user_id = p_owner_id)
    group by 1
  ),
  w_won as (
    select
      date_trunc('week', coalesce(d.closed_at, d.updated_at)) as wk,
      count(*) as deals_won
    from public.deals d
    left join public.contacts ct on ct.id = d.contact_id
    where d.workspace_id = p_workspace_id
      and d.deleted_at is null
      and d.status = 'won'
      and coalesce(d.closed_at, d.updated_at) >= v_start
      and coalesce(d.closed_at, d.updated_at) <= v_end
      and (v_channel is null or ct.channel = v_channel)
      and (p_owner_id is null or d.owner_user_id = p_owner_id)
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'week_start',         to_char(w.week_start at time zone 'UTC', 'YYYY-MM-DD'),
    'new_leads',          coalesce(wl.new_leads, 0),
    'qualified_leads',    coalesce(wl.qualified_leads, 0),
    'meetings_scheduled', coalesce(wm.meetings_scheduled, 0),
    'deals_won',          coalesce(ww.deals_won, 0)
  ) order by w.week_start asc), '[]'::jsonb)
  into v_weekly
  from weeks w
  left join w_leads wl on wl.wk = w.week_start
  left join w_meetings wm on wm.wk = w.week_start
  left join w_won ww on ww.wk = w.week_start;

  return jsonb_build_object(
    'period_start',       v_start,
    'period_end',         v_end,
    'first_response',     v_first_response,
    'leads',              v_leads,
    'meetings',           v_meetings,
    'funnel',             v_funnel,
    'agents_performance', v_agents,
    'ai_activity',        v_ai,
    'weekly_evolution',   v_weekly
  );
end;
$$;

revoke execute on function public.get_pilot_kpis(uuid, timestamptz, timestamptz, text, uuid) from public, anon;
grant execute on function public.get_pilot_kpis(uuid, timestamptz, timestamptz, text, uuid) to authenticated, service_role;
