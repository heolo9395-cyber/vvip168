create table if not exists public.member_mahjong_slot_state (
  username text primary key references public.member_accounts(username) on delete cascade,
  free_spins integer not null default 0 check (free_spins between 0 and 1000),
  free_bet numeric(18,2) not null default 0 check (free_bet >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.member_mahjong_slot_spins (
  request_id uuid primary key,
  username text not null references public.member_accounts(username) on delete cascade,
  stake numeric(18,2) not null check (stake >= 0),
  payout numeric(18,2) not null check (payout >= 0),
  outcome jsonb not null,
  balance_after numeric(18,2) not null check (balance_after >= 0),
  free_spins_after integer not null check (free_spins_after between 0 and 1000),
  created_at timestamptz not null default now()
);

alter table public.member_mahjong_slot_state enable row level security;
alter table public.member_mahjong_slot_spins enable row level security;

create or replace function public.member_play_mahjong_slot(
  p_username text,
  p_request_id uuid,
  p_stake numeric,
  p_payout numeric,
  p_free_award integer,
  p_is_free boolean,
  p_outcome jsonb
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_existing public.member_mahjong_slot_spins%rowtype;
  v_balance numeric(18,2);
  v_bet numeric(18,2);
  v_free integer;
  v_free_bet numeric(18,2);
  v_balance_after numeric(18,2);
  v_debit_after numeric(18,2);
begin
  if p_request_id is null or p_username is null or p_stake < 0 or p_payout < 0 or p_free_award < 0 or p_free_award > 100 or p_is_free is null or p_outcome is null then
    raise exception 'invalid mahjong slot spin';
  end if;

  select * into v_existing from member_mahjong_slot_spins where request_id=p_request_id;
  if found then
    if v_existing.username<>p_username then raise exception 'mahjong slot request id conflict'; end if;
    return jsonb_build_object('ok',true,'duplicate',true,'balance',v_existing.balance_after,
      'payout',v_existing.payout,'freeSpins',v_existing.free_spins_after,'outcome',v_existing.outcome);
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_username,0));
  select * into v_existing from member_mahjong_slot_spins where request_id=p_request_id;
  if found then
    if v_existing.username<>p_username then raise exception 'mahjong slot request id conflict'; end if;
    return jsonb_build_object('ok',true,'duplicate',true,'balance',v_existing.balance_after,
      'payout',v_existing.payout,'freeSpins',v_existing.free_spins_after,'outcome',v_existing.outcome);
  end if;

  select balance into v_balance from member_accounts where username=p_username for update;
  if not found then raise exception 'member not found'; end if;
  insert into member_mahjong_slot_state(username) values(p_username) on conflict(username) do nothing;
  select free_spins,free_bet into v_free,v_free_bet from member_mahjong_slot_state where username=p_username for update;

  if p_is_free then
    if v_free<=0 or v_free_bet<=0 or p_stake<>0 then raise exception 'mahjong free spin unavailable'; end if;
    v_bet:=v_free_bet;
    v_free:=v_free-1;
  else
    if v_free>0 or p_stake not in (0.20,0.50,1,2,5,10,20,50,100) then raise exception 'mahjong slot state changed'; end if;
    v_bet:=p_stake;
    if v_balance<v_bet then raise exception 'insufficient balance'; end if;
  end if;

  if p_payout>round(v_bet*5000,2) then raise exception 'mahjong payout exceeds limit'; end if;
  v_balance_after:=round(v_balance-(case when p_is_free then 0 else v_bet end)+p_payout,2);
  v_debit_after:=round(v_balance-(case when p_is_free then 0 else v_bet end),2);
  update member_accounts set balance=v_balance_after,updated_at=now() where username=p_username;

  if not p_is_free then
    insert into member_balance_ledger(username,amount,balance_after,entry_type,reference,metadata)
    values(p_username,-v_bet,v_debit_after,'slot_wager',p_request_id::text,jsonb_build_object('game','mahjong_slot'));
  end if;
  if p_payout>0 then
    insert into member_balance_ledger(username,amount,balance_after,entry_type,reference,metadata)
    values(p_username,p_payout,v_balance_after,'slot_payout',p_request_id::text,jsonb_build_object('game','mahjong_slot'));
  end if;

  v_free:=least(1000,v_free+p_free_award);
  if p_free_award>0 and not p_is_free then v_free_bet:=v_bet; end if;
  if v_free=0 then v_free_bet:=0; end if;
  update member_mahjong_slot_state set free_spins=v_free,free_bet=v_free_bet,updated_at=now() where username=p_username;
  insert into member_mahjong_slot_spins(request_id,username,stake,payout,outcome,balance_after,free_spins_after)
  values(p_request_id,p_username,v_bet,p_payout,p_outcome,v_balance_after,v_free);

  return jsonb_build_object('ok',true,'balance',v_balance_after,'payout',p_payout,'freeSpins',v_free,'outcome',p_outcome);
end $$;

revoke all on function public.member_play_mahjong_slot(text,uuid,numeric,numeric,integer,boolean,jsonb) from public, anon, authenticated;
grant execute on function public.member_play_mahjong_slot(text,uuid,numeric,numeric,integer,boolean,jsonb) to service_role;
