-- PK10-only server draw setup. This migration deliberately leaves horse racing alone.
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
      else clock_timestamp() + interval '5 minutes'
    end
  )
  on conflict (game) do nothing;
end $$;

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
  if p_game <> 'pk10' then
    raise exception 'unsupported game';
  end if;
  if jsonb_typeof(p_candidate -> 'ranks') <> 'array'
     or jsonb_array_length(p_candidate -> 'ranks') <> 10
     or (select count(distinct value) from jsonb_array_elements(p_candidate -> 'ranks') as item(value)) <> 10 then
    raise exception 'invalid pk10 candidate';
  end if;

  select * into round_row
  from public.secure_race_rounds
  where game = 'pk10'
  for update;

  if not found then
    raise exception 'pk10 round is not initialized';
  end if;

  select * into previous_draw
  from public.secure_race_draws
  where game = 'pk10' and issue = round_row.current_issue - 1;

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
  values ('pk10', round_row.current_issue, p_candidate)
  on conflict (game, issue) do nothing;

  select * into previous_draw
  from public.secure_race_draws
  where game = 'pk10' and issue = round_row.current_issue;

  next_close := clock_timestamp() + interval '5 minutes';
  update public.secure_race_rounds
  set current_issue = round_row.current_issue + 1,
      closes_at = next_close,
      updated_at = clock_timestamp()
  where game = 'pk10';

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
