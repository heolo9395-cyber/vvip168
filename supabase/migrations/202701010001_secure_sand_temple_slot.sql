create table if not exists public.member_sand_temple_slot_state (
  username text primary key references public.member_accounts(username) on delete cascade,
  free_spins integer not null default 0 check (free_spins >= 0),
  free_bet numeric(18,2) not null default 0 check (free_bet >= 0),
  orb_total numeric(18,2) not null default 0 check (orb_total >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.member_sand_temple_slot_spins (
  request_id uuid primary key,
  username text not null references public.member_accounts(username) on delete cascade,
  stake numeric(18,2) not null,
  payout numeric(18,2) not null,
  outcome jsonb not null,
  balance_after numeric(18,2) not null,
  free_spins_after integer not null,
  created_at timestamptz not null default now()
);

alter table public.member_sand_temple_slot_state enable row level security;
alter table public.member_sand_temple_slot_spins enable row level security;
revoke all on public.member_sand_temple_slot_state, public.member_sand_temple_slot_spins from public, anon, authenticated;
grant all on public.member_sand_temple_slot_state, public.member_sand_temple_slot_spins to service_role;

create or replace function public.member_play_sand_temple_slot(
  p_username text,
  p_request_id uuid,
  p_stake numeric,
  p_payout numeric,
  p_free_award integer,
  p_is_free boolean,
  p_is_buy boolean,
  p_expected_free_spins integer,
  p_expected_orb_total numeric,
  p_orb_total numeric,
  p_outcome jsonb
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_existing public.member_sand_temple_slot_spins%rowtype;
  v_balance numeric(18,2);
  v_balance_after numeric(18,2);
  v_debit_after numeric(18,2);
  v_bet numeric(18,2);
  v_charge numeric(18,2);
  v_free integer;
  v_free_bet numeric(18,2);
  v_orb_total numeric(18,2);
begin
  if p_request_id is null or p_username is null or p_stake < 0 or p_payout < 0 or p_free_award not in (0,5,15)
    or p_expected_free_spins is null or p_expected_free_spins < 0
    or p_expected_orb_total is null or p_expected_orb_total < 0 or p_orb_total is null or p_orb_total < 0 or p_outcome is null then
    raise exception 'invalid sand temple spin';
  end if;
  select * into v_existing from public.member_sand_temple_slot_spins where request_id=p_request_id;
  if found then
    if v_existing.username<>p_username then raise exception 'sand temple request id conflict'; end if;
    return jsonb_build_object('ok',true,'duplicate',true,'balance',v_existing.balance_after,'payout',v_existing.payout,'freeSpins',v_existing.free_spins_after,'outcome',v_existing.outcome);
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_username,0));
  select * into v_existing from public.member_sand_temple_slot_spins where request_id=p_request_id;
  if found then
    if v_existing.username<>p_username then raise exception 'sand temple request id conflict'; end if;
    return jsonb_build_object('ok',true,'duplicate',true,'balance',v_existing.balance_after,'payout',v_existing.payout,'freeSpins',v_existing.free_spins_after,'outcome',v_existing.outcome);
  end if;

  select balance into v_balance from public.member_accounts where username=p_username for update;
  if not found then raise exception 'member not found'; end if;
  insert into public.member_sand_temple_slot_state(username) values(p_username) on conflict(username) do nothing;
  select free_spins,free_bet,orb_total into v_free,v_free_bet,v_orb_total from public.member_sand_temple_slot_state where username=p_username for update;
  if v_free<>p_expected_free_spins or v_orb_total<>p_expected_orb_total then raise exception 'sand temple state changed'; end if;

  if p_is_free then
    if p_is_buy or v_free<=0 or v_free_bet<=0 or p_stake<>0 or p_free_award not in (0,5) then raise exception 'sand temple free spin unavailable'; end if;
    v_bet:=v_free_bet;
    v_charge:=0;
    v_free:=v_free-1+p_free_award;
    v_orb_total:=p_orb_total;
  else
    if v_free>0 or p_expected_free_spins<>0 or p_expected_orb_total<>0 or p_stake not in (0.20,0.40,1,2,5,10,20,50,100) then raise exception 'sand temple spin state changed'; end if;
    v_bet:=p_stake;
    v_charge:=case when p_is_buy then v_bet*25 else v_bet end;
    if p_is_buy and p_free_award<>15 then raise exception 'invalid sand temple free game purchase'; end if;
    if not p_is_buy and p_free_award not in (0,15) then raise exception 'invalid sand temple free award'; end if;
    if v_balance<v_charge then raise exception 'insufficient balance'; end if;
    if p_free_award=15 then v_free:=15;v_free_bet:=v_bet;v_orb_total:=0;
    else v_free:=0;v_free_bet:=0;v_orb_total:=0; end if;
  end if;

  v_balance_after:=round(v_balance-v_charge+p_payout,2);
  v_debit_after:=round(v_balance-v_charge,2);
  update public.member_accounts set balance=v_balance_after,updated_at=now() where username=p_username;
  if v_charge>0 then
    insert into public.member_balance_ledger(username,amount,balance_after,entry_type,reference,metadata)
    values(p_username,-v_charge,v_debit_after,'slot_wager',p_request_id::text,jsonb_build_object('game','sand_temple_slot','buyFreeGame',p_is_buy,'stake',v_bet));
  end if;
  if p_payout>0 then
    insert into public.member_balance_ledger(username,amount,balance_after,entry_type,reference,metadata)
    values(p_username,p_payout,v_balance_after,'slot_payout',p_request_id::text,jsonb_build_object('game','sand_temple_slot'));
  end if;
  if v_free=0 then v_free_bet:=0;v_orb_total:=0; end if;
  update public.member_sand_temple_slot_state set free_spins=v_free,free_bet=v_free_bet,orb_total=v_orb_total,updated_at=now() where username=p_username;
  insert into public.member_sand_temple_slot_spins(request_id,username,stake,payout,outcome,balance_after,free_spins_after)
  values(p_request_id,p_username,v_charge,p_payout,p_outcome,v_balance_after,v_free);
  return jsonb_build_object('ok',true,'balance',v_balance_after,'payout',p_payout,'freeSpins',v_free,'freeBet',v_free_bet,'orbTotal',v_orb_total,'outcome',p_outcome);
end $$;

revoke all on function public.member_play_sand_temple_slot(text,uuid,numeric,numeric,integer,boolean,boolean,integer,numeric,numeric,jsonb) from public, anon, authenticated;
grant execute on function public.member_play_sand_temple_slot(text,uuid,numeric,numeric,integer,boolean,boolean,integer,numeric,numeric,jsonb) to service_role;
