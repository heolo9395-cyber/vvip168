-- One authoritative 金钻零九 issue clock and result across devices.
create table if not exists public.secure_d09_rounds (
  game text primary key check (game = 'digit09'),
  current_issue bigint not null,
  closes_at timestamptz not null,
  updated_at timestamptz not null default clock_timestamp()
);

create table if not exists public.secure_d09_draws (
  issue bigint primary key,
  number smallint not null check (number between 0 and 9),
  drawn_at timestamptz not null default clock_timestamp()
);

alter table public.secure_d09_rounds enable row level security;
alter table public.secure_d09_draws enable row level security;
revoke all on public.secure_d09_rounds from anon, authenticated;
revoke all on public.secure_d09_draws from anon, authenticated;
grant all on public.secure_d09_rounds to service_role;
grant all on public.secure_d09_draws to service_role;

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

  saved_issue := coalesce(nullif(saved_payload ->> 'd09Issue', '')::bigint, 900102);
  saved_draw_ms := nullif(saved_payload #>> '{d09Round,nextDrawAt}', '')::numeric;

  insert into public.secure_d09_rounds(game, current_issue, closes_at)
  values (
    'digit09',
    saved_issue,
    case when saved_draw_ms is not null and saved_draw_ms > 0
      then to_timestamp(saved_draw_ms / 1000.0)
      else clock_timestamp() + interval '45 seconds'
    end
  )
  on conflict (game) do nothing;

  insert into public.secure_d09_draws(issue, number, drawn_at)
  select (draw ->> 'issue')::bigint, (draw ->> 'num')::smallint, clock_timestamp()
  from jsonb_array_elements(
    case when jsonb_typeof(saved_payload -> 'd09History') = 'array'
      then saved_payload -> 'd09History' else '[]'::jsonb end
  ) as item(draw)
  where draw ->> 'issue' ~ '^[0-9]+$'
    and draw ->> 'num' ~ '^[0-9]$'
  on conflict (issue) do nothing;
end $$;

create or replace function public.resolve_secure_d09_draw()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  round_row public.secure_d09_rounds%rowtype;
  draw_row public.secure_d09_draws%rowtype;
  next_close timestamptz;
begin
  select * into round_row
  from public.secure_d09_rounds
  where game = 'digit09'
  for update;

  if not found then
    raise exception '金钻零九 round is not initialized';
  end if;

  if clock_timestamp() < round_row.closes_at then
    select * into draw_row
    from public.secure_d09_draws
    where issue = round_row.current_issue - 1;

    return jsonb_build_object(
      'status', 'waiting',
      'issue', round_row.current_issue,
      'closesAt', round_row.closes_at,
      'lastResultIssue', draw_row.issue,
      'lastResult', draw_row.number
    );
  end if;

  insert into public.secure_d09_draws(issue, number)
  values (round_row.current_issue, floor(random() * 10)::smallint)
  on conflict (issue) do nothing;

  select * into draw_row
  from public.secure_d09_draws
  where issue = round_row.current_issue;

  next_close := clock_timestamp() + interval '45 seconds';
  update public.secure_d09_rounds
  set current_issue = round_row.current_issue + 1,
      closes_at = next_close,
      updated_at = clock_timestamp()
  where game = 'digit09';

  return jsonb_build_object(
    'status', 'drawn',
    'issue', draw_row.issue,
    'result', draw_row.number,
    'nextIssue', round_row.current_issue + 1,
    'closesAt', next_close
  );
end $$;

revoke all on function public.resolve_secure_d09_draw() from public;
grant execute on function public.resolve_secure_d09_draw() to anon, authenticated, service_role;
