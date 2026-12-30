create table if not exists public.secure_race_rounds (
  game text primary key check (game in ('pk10', 'horse')),
  current_issue bigint not null,
  closes_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.secure_race_draws (
  game text not null check (game in ('pk10', 'horse')),
  issue bigint not null,
  result jsonb not null,
  drawn_at timestamptz not null default now(),
  primary key (game, issue)
);

alter table public.secure_race_rounds enable row level security;
alter table public.secure_race_draws enable row level security;
revoke all on public.secure_race_rounds from anon, authenticated;
revoke all on public.secure_race_draws from anon, authenticated;
grant all on public.secure_race_rounds to service_role;
grant all on public.secure_race_draws to service_role;

do $$
declare
  saved_payload jsonb;
  saved_issue bigint;
  saved_draw_ms numeric;
begin
  select payload into saved_payload
  from public.lottery_state
  where id = 'marksix_vip_split_v1'
  limit 1;

  saved_issue := coalesce(nullif(saved_payload ->> 'pk10Issue', '')::bigint, 20261226001);
  saved_draw_ms := nullif(saved_payload #>> '{pk10Round,nextDrawAt}', '')::numeric;

  insert into public.secure_race_rounds(game, current_issue, closes_at)
  values (
    'pk10',
    saved_issue,
    case when saved_draw_ms is not null and saved_draw_ms > 0
      then to_timestamp(saved_draw_ms / 1000.0)
      else now() + interval '5 minutes'
    end
  )
  on conflict (game) do nothing;
end $$;

insert into public.secure_race_rounds(game, current_issue, closes_at)
values ('horse', 20261226001, now() + interval '5 minutes')
on conflict (game) do nothing;

create or replace function public.resolve_secure_race_draw(p_game text, p_candidate jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  round_row public.secure_race_rounds%rowtype;
  previous_draw public.secure_race_draws%rowtype;
  next_close timestamptz;
begin
  if p_game not in ('pk10', 'horse') then
    raise exception 'unsupported game';
  end if;

  select * into round_row
  from public.secure_race_rounds
  where game = p_game
  for update;

  if not found then
    raise exception 'secure round is not initialized';
  end if;

  select * into previous_draw
  from public.secure_race_draws
  where game = p_game and issue = round_row.current_issue - 1;

  if clock_timestamp() < round_row.closes_at then
    return jsonb_build_object(
      'status', 'waiting',
      'issue', round_row.current_issue,
      'closesAt', round_row.closes_at,
      'lastResult', case when found then previous_draw.result else null end,
      'lastResultIssue', case when found then previous_draw.issue else null end
    );
  end if;

  insert into public.secure_race_draws(game, issue, result)
  values (p_game, round_row.current_issue, p_candidate)
  on conflict (game, issue) do nothing;

  select * into previous_draw
  from public.secure_race_draws
  where game = p_game and issue = round_row.current_issue;

  next_close := clock_timestamp() + interval '5 minutes';
  update public.secure_race_rounds
  set current_issue = round_row.current_issue + 1,
      closes_at = next_close,
      updated_at = clock_timestamp()
  where game = p_game;

  return jsonb_build_object(
    'status', 'drawn',
    'issue', previous_draw.issue,
    'result', previous_draw.result,
    'nextIssue', round_row.current_issue + 1,
    'closesAt', next_close
  );
end $$;

revoke all on function public.resolve_secure_race_draw(text, jsonb) from public, anon, authenticated;
grant execute on function public.resolve_secure_race_draw(text, jsonb) to service_role;

-- The live horse page uses a server-owned three-minute clock. pg_cron checks once per minute;
-- the function itself is idempotent and only draws after the round closes.
update public.secure_race_rounds
set closes_at = clock_timestamp() + interval '3 minutes', updated_at = clock_timestamp()
where game = 'horse';

create or replace function public.run_horse_race_cron()
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.secure_race_rounds%rowtype; v_order int[]; v_result jsonb; d_issue bigint;
begin
  select * into r from public.secure_race_rounds where game = 'horse' for update;
  if not found then raise exception 'horse round is not initialized'; end if;
  if clock_timestamp() < r.closes_at then
    return jsonb_build_object('status','waiting','issue',r.current_issue,'closesAt',r.closes_at);
  end if;
  select array_agg(n order by gen_random_uuid()) into v_order from generate_series(1,8) as n;
  v_result := jsonb_build_object('order', to_jsonb(v_order));
  insert into public.secure_race_draws(game, issue, result)
  values ('horse', r.current_issue, v_result) on conflict (game, issue) do nothing;
  select issue into d_issue from public.secure_race_draws where game='horse' and issue=r.current_issue;
  update public.secure_race_rounds
  set current_issue=r.current_issue+1, closes_at=clock_timestamp()+interval '3 minutes', updated_at=clock_timestamp()
  where game='horse';
  return jsonb_build_object('status','drawn','issue',d_issue,'result',v_result,'nextIssue',r.current_issue+1,
    'closesAt',(select closes_at from public.secure_race_rounds where game='horse'));
end $$;
revoke all on function public.run_horse_race_cron() from public, anon, authenticated;
grant execute on function public.run_horse_race_cron() to service_role;
grant execute on function public.run_horse_race_cron() to anon, authenticated;

create or replace function public.get_horse_race_snapshot()
returns jsonb language sql security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('currentIssue',r.current_issue,'closesAt',r.closes_at,
    'lastResultIssue',d.issue,'lastResult',d.result)
  from public.secure_race_rounds r
  left join lateral (select issue,result from public.secure_race_draws
    where game='horse' and issue=r.current_issue-1) d on true
  where r.game='horse';
$$;
revoke all on function public.get_horse_race_snapshot() from public;
grant execute on function public.get_horse_race_snapshot() to anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname='horse-racing-every-minute';
select cron.schedule('horse-racing-every-minute','* * * * *','select public.run_horse_race_cron();');
