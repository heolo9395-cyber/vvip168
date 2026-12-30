-- One authoritative Taiwan 539 round clock and result for every device.
create table if not exists public.secure_l539_rounds (
  game text primary key check (game = 'l539'),
  current_issue bigint not null,
  closes_at timestamptz not null,
  updated_at timestamptz not null default clock_timestamp()
);

create table if not exists public.secure_l539_draws (
  issue bigint primary key,
  numbers jsonb not null,
  drawn_at timestamptz not null default clock_timestamp(),
  check (jsonb_typeof(numbers) = 'array' and jsonb_array_length(numbers) = 5)
);

alter table public.secure_l539_rounds enable row level security;
alter table public.secure_l539_draws enable row level security;
revoke all on public.secure_l539_rounds from anon, authenticated;
revoke all on public.secure_l539_draws from anon, authenticated;
grant all on public.secure_l539_rounds to service_role;
grant all on public.secure_l539_draws to service_role;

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

  saved_issue := coalesce(nullif(saved_payload ->> 'l539Issue', '')::bigint, 5390102);
  saved_draw_ms := nullif(saved_payload #>> '{l539Round,nextDrawAt}', '')::numeric;

  insert into public.secure_l539_rounds(game, current_issue, closes_at)
  values (
    'l539',
    saved_issue,
    case when saved_draw_ms is not null and saved_draw_ms > 0
      then to_timestamp(saved_draw_ms / 1000.0)
      else clock_timestamp() + interval '3 minutes'
    end
  )
  on conflict (game) do nothing;

  insert into public.secure_l539_draws(issue, numbers, drawn_at)
  select
    (draw ->> 'issue')::bigint,
    draw -> 'numbers',
    clock_timestamp()
  from jsonb_array_elements(
    case when jsonb_typeof(saved_payload -> 'l539History') = 'array'
      then saved_payload -> 'l539History' else '[]'::jsonb end
  ) as item(draw)
  where case when jsonb_typeof(draw -> 'numbers') = 'array'
    then jsonb_array_length(draw -> 'numbers') = 5 else false end
    and (select count(distinct value::numeric)
         from jsonb_array_elements_text(draw -> 'numbers') as n(value)
         where value ~ '^[0-9]+$') = 5
    and not exists (
      select 1 from jsonb_array_elements_text(draw -> 'numbers') as n(value)
      where case when value ~ '^[0-9]+$'
        then value::numeric < 1 or value::numeric > 39 else true end
    )
    and draw ->> 'issue' ~ '^[0-9]+$'
  on conflict (issue) do nothing;
end $$;

create or replace function public.resolve_secure_l539_draw()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  round_row public.secure_l539_rounds%rowtype;
  draw_row public.secure_l539_draws%rowtype;
  drawn_numbers jsonb;
  next_close timestamptz;
begin
  select * into round_row
  from public.secure_l539_rounds
  where game = 'l539'
  for update;

  if not found then
    raise exception '539 round is not initialized';
  end if;

  if clock_timestamp() < round_row.closes_at then
    select * into draw_row
    from public.secure_l539_draws
    where issue = round_row.current_issue - 1;

    return jsonb_build_object(
      'status', 'waiting',
      'issue', round_row.current_issue,
      'closesAt', round_row.closes_at,
      'lastResultIssue', case when found then draw_row.issue else null end,
      'lastResult', case when found then draw_row.numbers else null end
    );
  end if;

  select jsonb_agg(n order by draw_order) into drawn_numbers
  from (
    select n, random() as draw_order
    from generate_series(1, 39) as n
    order by draw_order
    limit 5
  ) picked;

  insert into public.secure_l539_draws(issue, numbers)
  values (round_row.current_issue, drawn_numbers)
  on conflict (issue) do nothing;

  select * into draw_row
  from public.secure_l539_draws
  where issue = round_row.current_issue;

  next_close := clock_timestamp() + interval '3 minutes';
  update public.secure_l539_rounds
  set current_issue = round_row.current_issue + 1,
      closes_at = next_close,
      updated_at = clock_timestamp()
  where game = 'l539';

  return jsonb_build_object(
    'status', 'drawn',
    'issue', draw_row.issue,
    'result', draw_row.numbers,
    'nextIssue', round_row.current_issue + 1,
    'closesAt', next_close
  );
end $$;

revoke all on function public.resolve_secure_l539_draw() from public;
grant execute on function public.resolve_secure_l539_draw() to anon, authenticated, service_role;
