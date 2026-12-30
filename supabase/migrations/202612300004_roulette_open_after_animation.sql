alter table public.secure_roulette_rounds
  add column if not exists opens_at timestamptz not null default now();

create or replace function public.member_resolve_roulette_draw(p_result integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  r public.secure_roulette_rounds%rowtype;
  d public.secure_roulette_draws%rowtype;
  next_open timestamptz;
  next_close timestamptz;
begin
  if p_result<0 or p_result>36 then raise exception 'invalid roulette number'; end if;
  select * into r from secure_roulette_rounds where game='roulette' for update;
  if not found then raise exception 'roulette round not initialized'; end if;
  if now()<r.closes_at then
    select * into d from secure_roulette_draws where issue=r.current_issue-1;
    return jsonb_build_object(
      'status','waiting','issue',r.current_issue,'opensAt',r.opens_at,'closesAt',r.closes_at,
      'lastResultIssue',case when found then d.issue else null end,
      'lastResult',case when found then d.number else null end,
      'serverNow',now()
    );
  end if;
  insert into secure_roulette_draws(issue,number) values(r.current_issue,p_result)
    on conflict(issue) do nothing;
  select * into d from secure_roulette_draws where issue=r.current_issue;
  next_open:=now()+interval '10 seconds';
  next_close:=next_open+interval '120 seconds';
  update secure_roulette_rounds
    set current_issue=r.current_issue+1,opens_at=next_open,closes_at=next_close,updated_at=now()
    where game='roulette';
  return jsonb_build_object(
    'status','drawn','issue',d.issue,'result',d.number,'nextIssue',r.current_issue+1,
    'opensAt',next_open,'closesAt',next_close,'serverNow',now()
  );
end $$;
revoke all on function public.member_resolve_roulette_draw(integer) from public,anon,authenticated;
grant execute on function public.member_resolve_roulette_draw(integer) to service_role;
