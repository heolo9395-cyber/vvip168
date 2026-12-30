-- Move the secure D09 draw clock to 90 seconds and catch its issue up to history.
update public.secure_d09_rounds r
set current_issue = greatest(
      r.current_issue,
      coalesce((select max(d.issue) + 1 from public.secure_d09_draws d), r.current_issue)
    ),
    closes_at = clock_timestamp() + interval '90 seconds',
    updated_at = clock_timestamp()
where r.game = 'digit09';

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

  next_close := clock_timestamp() + interval '90 seconds';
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
