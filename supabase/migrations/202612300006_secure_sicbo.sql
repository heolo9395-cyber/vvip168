alter table public.member_game_bets drop constraint if exists member_game_bets_game_check;
alter table public.member_game_bets add constraint member_game_bets_game_check
  check (game in ('marksix','bingo','l539','digit09','ca28','pk10','horse_racing','roulette','baccarat','sicbo'));

alter table public.member_secure_rounds drop constraint if exists member_secure_rounds_game_check;
alter table public.member_secure_rounds add constraint member_secure_rounds_game_check
  check (game in ('marksix','ca28','sicbo'));
alter table public.member_secure_draws drop constraint if exists member_secure_draws_game_check;
alter table public.member_secure_draws add constraint member_secure_draws_game_check
  check (game in ('marksix','ca28','sicbo'));

insert into public.member_secure_rounds(game,current_issue,closes_at,interval_seconds)
values ('sicbo',1,clock_timestamp()+interval '90 seconds',90)
on conflict(game) do nothing;

create or replace function public.member_place_game_bets(
  p_username text, p_game text, p_issue bigint, p_request_id text, p_bets jsonb
) returns table(balance numeric, duplicate boolean)
language plpgsql security definer set search_path=public,pg_temp as $$
declare v_balance numeric(18,2); v_total numeric(18,2); v_existing public.member_wager_requests%rowtype; v_bet jsonb;
begin
  if p_game not in ('marksix','bingo','l539','digit09','ca28','pk10','horse_racing','roulette','baccarat','sicbo')
    or p_issue<=0 or p_request_id='' or jsonb_typeof(p_bets)<>'array'
    or jsonb_array_length(p_bets)<1 or jsonb_array_length(p_bets)>100 then raise exception 'invalid wager'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_username,0));
  select a.balance into v_balance from member_accounts a where a.username=p_username for update;
  if not found then raise exception 'member not found'; end if;
  select * into v_existing from member_wager_requests where username=p_username and request_id=p_request_id;
  if found then
    if v_existing.game<>p_game or v_existing.issue<>p_issue then raise exception 'request id conflict'; end if;
    return query select v_balance,true; return;
  end if;
  if exists(select 1 from jsonb_array_elements(p_bets) b(item) where coalesce(b.item->>'id','')=''
    or coalesce(b.item->>'type','')='' or coalesce(b.item->>'target','')=''
    or coalesce((b.item->>'amount')::numeric,0)<=0 or coalesce((b.item->>'odds')::numeric,0)<=0)
    then raise exception 'invalid bet item'; end if;
  if exists(select 1 from jsonb_array_elements(p_bets) b(item) group by b.item->>'id' having count(*)>1)
    then raise exception 'duplicate bet id'; end if;
  select round(sum((b.item->>'amount')::numeric),2) into v_total from jsonb_array_elements(p_bets) b(item);
  if v_total<=0 or v_balance<v_total then raise exception 'insufficient balance'; end if;
  if exists(select 1 from member_game_bets g join jsonb_array_elements(p_bets) b(item) on g.id=b.item->>'id')
    then raise exception 'bet id conflict'; end if;
  v_balance:=v_balance-v_total;
  update member_accounts set balance=v_balance,updated_at=now() where username=p_username;
  insert into member_wager_requests(username,request_id,game,issue,total) values(p_username,p_request_id,p_game,p_issue,v_total);
  insert into member_balance_ledger(username,amount,balance_after,entry_type,reference,metadata)
    values(p_username,-v_total,v_balance,'game_wager',p_request_id,jsonb_build_object('game',p_game,'issue',p_issue));
  for v_bet in select value from jsonb_array_elements(p_bets) loop
    insert into member_game_bets(id,username,game,issue,bet_type,target,odds,amount,request_id)
      values(v_bet->>'id',p_username,p_game,p_issue,v_bet->>'type',v_bet->>'target',round((v_bet->>'odds')::numeric,4),round((v_bet->>'amount')::numeric,2),p_request_id);
  end loop;
  return query select v_balance,false;
end $$;
revoke all on function public.member_place_game_bets(text,text,bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.member_place_game_bets(text,text,bigint,text,jsonb) to service_role;

create or replace function public.member_resolve_extra_draw(p_game text,p_result jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp
as $$
declare r public.member_secure_rounds%rowtype; d public.member_secure_draws%rowtype; next_close timestamptz;
begin
  if p_game not in ('marksix','ca28','sicbo') then raise exception 'invalid game draw'; end if;
  if p_game='sicbo' then
    if jsonb_typeof(p_result)<>'array' or jsonb_array_length(p_result)<>3
      or exists(select 1 from jsonb_array_elements(p_result) x(v) where jsonb_typeof(x.v)<>'number' or (x.v#>>'{}')::integer not between 1 and 6)
      then raise exception 'invalid sicbo draw'; end if;
  elsif jsonb_typeof(p_result)<>'object' then raise exception 'invalid game draw'; end if;
  select * into r from member_secure_rounds where game=p_game for update;
  if not found then raise exception 'round not initialized'; end if;
  if clock_timestamp()<r.closes_at then
    select * into d from member_secure_draws where game=p_game and issue=r.current_issue-1;
    return jsonb_build_object('status','waiting','issue',r.current_issue,'closesAt',r.closes_at,'lastResultIssue',d.issue,'lastResult',d.result);
  end if;
  insert into member_secure_draws(game,issue,result) values(p_game,r.current_issue,p_result) on conflict(game,issue) do nothing;
  select * into d from member_secure_draws where game=p_game and issue=r.current_issue;
  next_close:=clock_timestamp()+make_interval(secs=>r.interval_seconds);
  update member_secure_rounds set current_issue=r.current_issue+1,closes_at=next_close,updated_at=clock_timestamp() where game=p_game;
  return jsonb_build_object('status','drawn','issue',d.issue,'result',d.result,'nextIssue',r.current_issue+1,'closesAt',next_close);
end $$;
revoke all on function public.member_resolve_extra_draw(text,jsonb) from public,anon,authenticated;
grant execute on function public.member_resolve_extra_draw(text,jsonb) to service_role;
