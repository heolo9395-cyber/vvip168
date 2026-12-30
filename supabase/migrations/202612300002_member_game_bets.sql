create table if not exists public.member_game_bets (
  id text primary key,
  username text not null references public.member_accounts(username) on delete cascade,
  game text not null check (game in ('marksix','bingo','l539','digit09','ca28','pk10','horse_racing')),
  issue bigint not null,
  bet_type text not null,
  target text not null,
  odds numeric(14,4) not null check (odds > 0 and odds <= 1000000),
  amount numeric(18,2) not null check (amount > 0),
  status text not null default 'PENDING' check (status in ('PENDING','WIN','LOSS','LOSE','REFUND')),
  payout numeric(18,2) not null default 0 check (payout >= 0),
  request_id text not null,
  legacy boolean not null default false,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  unique(username, request_id, id)
);
create index if not exists member_game_bets_round_idx on public.member_game_bets(game, issue, status);
create index if not exists member_game_bets_user_idx on public.member_game_bets(username, created_at desc);

create table if not exists public.member_wager_requests (
  username text not null references public.member_accounts(username) on delete cascade,
  request_id text not null,
  game text not null,
  issue bigint not null,
  total numeric(18,2) not null check (total > 0),
  created_at timestamptz not null default now(),
  primary key(username, request_id)
);

alter table public.member_game_bets enable row level security;
alter table public.member_wager_requests enable row level security;
revoke all on public.member_game_bets, public.member_wager_requests from anon, authenticated;
grant all on public.member_game_bets, public.member_wager_requests to service_role;

create table if not exists public.member_game_odds (
  odds_key text primary key,
  odds_value numeric(14,4) not null check (odds_value > 0 and odds_value <= 1000000),
  updated_at timestamptz not null default now()
);
alter table public.member_game_odds enable row level security;
revoke all on public.member_game_odds from anon, authenticated;
grant all on public.member_game_odds to service_role;
insert into public.member_game_odds(odds_key,odds_value) values
 ('tema',48.5),('normalHit',6.8),('twoSides',1.96),('totalSides',1.95),('wave',2.85),('zodiac',11.5),('combo2',65)
on conflict(odds_key) do nothing;

create table if not exists public.member_rebate_claims (
  id bigint generated always as identity primary key,
  username text not null references public.member_accounts(username) on delete cascade,
  amount numeric(18,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);
alter table public.member_rebate_claims enable row level security;
revoke all on public.member_rebate_claims from anon, authenticated;
grant all on public.member_rebate_claims to service_role;

create or replace function public.member_claim_wager_rebate(p_username text)
returns table(balance numeric, rebate numeric)
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_balance numeric(18,2); v_rebate numeric(18,2); v_claim_id bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_username,0));
  select a.balance into v_balance from member_accounts a where a.username=p_username for update;
  if not found then raise exception 'member not found'; end if;
  select round(coalesce((select sum(total) from member_wager_requests where username=p_username),0)*0.01,2)
       - coalesce((select sum(amount) from member_rebate_claims where username=p_username),0)
    into v_rebate;
  v_rebate:=round(v_rebate,2);
  if v_rebate<0.01 then raise exception 'no rebate available'; end if;
  insert into member_rebate_claims(username,amount) values(p_username,v_rebate) returning id into v_claim_id;
  v_balance:=v_balance+v_rebate;
  update member_accounts set balance=v_balance,updated_at=now() where username=p_username;
  insert into member_balance_ledger(username,amount,balance_after,entry_type,reference,metadata)
  values(p_username,v_rebate,v_balance,'wager_rebate',v_claim_id::text,jsonb_build_object('claim_id',v_claim_id));
  return query select v_balance,v_rebate;
end $$;
revoke all on function public.member_claim_wager_rebate(text) from public,anon,authenticated;
grant execute on function public.member_claim_wager_rebate(text) to service_role;

create or replace function public.member_get_wager_rebate(p_username text)
returns numeric language sql security definer set search_path = public, pg_temp
as $$
  select greatest(0, round(coalesce((select sum(total) from member_wager_requests where username=p_username),0)*0.01,2)
    - coalesce((select sum(amount) from member_rebate_claims where username=p_username),0));
$$;
revoke all on function public.member_get_wager_rebate(text) from public,anon,authenticated;
grant execute on function public.member_get_wager_rebate(text) to service_role;

create or replace function public.member_place_game_bets(
  p_username text, p_game text, p_issue bigint, p_request_id text, p_bets jsonb
) returns table(balance numeric, duplicate boolean)
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_balance numeric(18,2);
  v_total numeric(18,2);
  v_existing public.member_wager_requests%rowtype;
  v_bet jsonb;
begin
  if p_game not in ('marksix','bingo','l539','digit09','ca28','pk10','horse_racing')
     or p_issue <= 0 or p_request_id = '' or jsonb_typeof(p_bets) <> 'array'
     or jsonb_array_length(p_bets) < 1 or jsonb_array_length(p_bets) > 100 then
    raise exception 'invalid wager';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_username, 0));
  select a.balance into v_balance from member_accounts a where a.username=p_username for update;
  if not found then raise exception 'member not found'; end if;
  select * into v_existing from member_wager_requests where username=p_username and request_id=p_request_id;
  if found then
    if v_existing.game<>p_game or v_existing.issue<>p_issue then raise exception 'request id conflict'; end if;
    return query select v_balance,true; return;
  end if;
  if exists(select 1 from jsonb_array_elements(p_bets) as b(item) where
      coalesce(b.item->>'id','')='' or coalesce(b.item->>'type','')='' or
      coalesce(b.item->>'target','')='' or coalesce((b.item->>'amount')::numeric,0)<=0 or
      coalesce((b.item->>'odds')::numeric,0)<=0) then raise exception 'invalid bet item'; end if;
  if exists(select 1 from jsonb_array_elements(p_bets) as b(item) group by b.item->>'id' having count(*)>1) then raise exception 'duplicate bet id'; end if;
  select round(sum((b.item->>'amount')::numeric),2) into v_total from jsonb_array_elements(p_bets) as b(item);
  if v_total<=0 or v_balance<v_total then raise exception 'insufficient balance'; end if;
  if exists(select 1 from public.member_game_bets g join jsonb_array_elements(p_bets) as b(item) on g.id=b.item->>'id') then raise exception 'bet id conflict'; end if;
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

create or replace function public.member_settle_game_bets(p_game text,p_issue bigint,p_results jsonb)
returns setof jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_bet public.member_game_bets%rowtype;
  v_row jsonb;
  v_payout numeric(18,2);
  v_status text;
  v_balance numeric(18,2);
begin
  if jsonb_typeof(p_results)<>'array' then raise exception 'invalid settlement'; end if;
  for v_bet in select * from member_game_bets where game=p_game and issue=p_issue and status='PENDING' order by username,id for update loop
    select x.item into v_row from jsonb_array_elements(p_results) as x(item) where x.item->>'id'=v_bet.id limit 1;
    if v_row is null then continue; end if;
    v_payout:=round(coalesce((v_row->>'payout')::numeric,0),2);
    v_status:=upper(coalesce(v_row->>'status','LOSS'));
    if v_status not in ('WIN','LOSS','LOSE','REFUND') or v_payout<0 or v_payout>round(v_bet.amount*v_bet.odds,2) then raise exception 'invalid payout'; end if;
    perform pg_advisory_xact_lock(hashtextextended(v_bet.username,0));
    select balance into v_balance from member_accounts where username=v_bet.username for update;
    update member_game_bets set status=v_status,payout=v_payout,settled_at=now() where id=v_bet.id;
    if v_payout>0 then
      v_balance:=v_balance+v_payout;
      update member_accounts set balance=v_balance,updated_at=now() where username=v_bet.username;
      insert into member_balance_ledger(username,amount,balance_after,entry_type,reference,metadata)
      values(v_bet.username,v_payout,v_balance,'game_payout',v_bet.id,jsonb_build_object('game',p_game,'issue',p_issue,'status',v_status));
    end if;
    return next jsonb_build_object('id',v_bet.id,'username',v_bet.username,'status',v_status,'payout',v_payout,'balance',v_balance);
  end loop;
end $$;
revoke all on function public.member_settle_game_bets(text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.member_settle_game_bets(text,bigint,jsonb) to service_role;

create table if not exists public.member_secure_rounds (
  game text primary key check (game in ('marksix','ca28')),
  current_issue bigint not null,
  closes_at timestamptz not null,
  interval_seconds integer not null check (interval_seconds between 30 and 3600),
  updated_at timestamptz not null default now()
);
create table if not exists public.member_secure_draws (
  game text not null check (game in ('marksix','ca28')),
  issue bigint not null,
  result jsonb not null,
  drawn_at timestamptz not null default now(),
  primary key(game,issue)
);
alter table public.member_secure_rounds enable row level security;
alter table public.member_secure_draws enable row level security;
revoke all on public.member_secure_rounds,public.member_secure_draws from anon,authenticated;
grant all on public.member_secure_rounds,public.member_secure_draws to service_role;

do $$
declare p jsonb;
begin
  select payload into p from public.lottery_state where id='marksix_vip_split_v1' limit 1;
  insert into public.member_secure_rounds(game,current_issue,closes_at,interval_seconds)
  values
    ('marksix',coalesce(nullif(p->>'issue','')::bigint,202600001),coalesce(to_timestamp(nullif(p#>>'{round,nextDrawAt}','')::numeric/1000.0),now()+interval '2 minutes'),120),
    ('ca28',coalesce(nullif(p->>'ca28Issue','')::bigint,2800001),coalesce(to_timestamp(nullif(p#>>'{ca28Round,nextDrawAt}','')::numeric/1000.0),now()+interval '3 minutes'),180)
  on conflict(game) do nothing;
end $$;

create or replace function public.member_resolve_extra_draw(p_game text,p_result jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp
as $$
declare r public.member_secure_rounds%rowtype; d public.member_secure_draws%rowtype; next_close timestamptz;
begin
  if p_game not in ('marksix','ca28') or jsonb_typeof(p_result)<>'object' then raise exception 'invalid game draw'; end if;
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
