create table if not exists public.member_thunder_slot_state (
  username text primary key references public.member_accounts(username) on delete cascade,
  free_spins integer not null default 0 check (free_spins >= 0),
  free_bet numeric(18,2) not null default 0 check (free_bet >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.member_thunder_slot_spins (
  request_id uuid primary key,
  username text not null references public.member_accounts(username) on delete cascade,
  stake numeric(18,2) not null,
  payout numeric(18,2) not null,
  outcome jsonb not null,
  balance_after numeric(18,2) not null,
  free_spins_after integer not null,
  created_at timestamptz not null default now()
);

alter table public.member_thunder_slot_state enable row level security;
alter table public.member_thunder_slot_spins enable row level security;
revoke all on public.member_thunder_slot_state, public.member_thunder_slot_spins from public, anon, authenticated;
grant all on public.member_thunder_slot_state, public.member_thunder_slot_spins to service_role;

-- Carry over any unspent free rounds that were previously awarded by Thunder Wrath.
insert into public.member_thunder_slot_state(username,free_spins,free_bet)
select s.username,s.free_spins,s.free_bet
from public.member_slot_state s
where s.free_spins>0 and s.free_bet in (2,5,10,20,50,100) and (
  select spins.outcome->>'game'
  from public.member_slot_spins spins
  where spins.username=s.username
  order by spins.created_at desc
  limit 1
)='thunder_slot'
on conflict(username) do nothing;

update public.member_slot_state s
set free_spins=0,free_bet=0,multiplier_step=0,updated_at=now()
where s.free_spins>0 and s.free_bet in (2,5,10,20,50,100) and exists (
  select 1 from public.member_thunder_slot_state t where t.username=s.username
) and (
  select spins.outcome->>'game'
  from public.member_slot_spins spins
  where spins.username=s.username
  order by spins.created_at desc
  limit 1
)='thunder_slot';

create or replace function public.member_play_thunder_slot(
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
  v_existing public.member_thunder_slot_spins%rowtype;
  v_balance numeric(18,2);
  v_balance_after numeric(18,2);
  v_debit_after numeric(18,2);
  v_bet numeric(18,2);
  v_free integer;
  v_free_bet numeric(18,2);
begin
  if p_request_id is null or p_username is null or p_stake is null or p_stake<0
    or p_payout is null or p_payout<0 or p_free_award is null
    or p_free_award not in (0,10) or p_is_free is null or p_outcome is null then
    raise exception 'invalid thunder slot spin';
  end if;

  select * into v_existing from public.member_thunder_slot_spins where request_id=p_request_id;
  if found then
    if v_existing.username<>p_username then raise exception 'thunder slot request id conflict'; end if;
    return jsonb_build_object('ok',true,'duplicate',true,'balance',v_existing.balance_after,
      'payout',v_existing.payout,'freeSpins',v_existing.free_spins_after,'outcome',v_existing.outcome);
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_username,0));
  select * into v_existing from public.member_thunder_slot_spins where request_id=p_request_id;
  if found then
    if v_existing.username<>p_username then raise exception 'thunder slot request id conflict'; end if;
    return jsonb_build_object('ok',true,'duplicate',true,'balance',v_existing.balance_after,
      'payout',v_existing.payout,'freeSpins',v_existing.free_spins_after,'outcome',v_existing.outcome);
  end if;

  select balance into v_balance from public.member_accounts where username=p_username for update;
  if not found then raise exception 'member not found'; end if;
  insert into public.member_thunder_slot_state(username) values(p_username) on conflict(username) do nothing;
  select free_spins,free_bet into v_free,v_free_bet
  from public.member_thunder_slot_state where username=p_username for update;

  if p_is_free then
    if v_free<=0 or v_free_bet<=0 or p_stake<>0 or p_free_award<>0 then
      raise exception 'thunder free spin unavailable';
    end if;
    v_bet:=v_free_bet;
    v_free:=v_free-1;
  else
    if v_free>0 or p_stake not in (2,5,10,20,50,100) then
      raise exception 'thunder slot state changed';
    end if;
    v_bet:=round(p_stake,2);
    if v_balance<v_bet then raise exception 'insufficient balance'; end if;
  end if;

  if p_payout>round(v_bet*5000,2) then raise exception 'thunder slot payout exceeds limit'; end if;
  v_balance_after:=round(v_balance-(case when p_is_free then 0 else v_bet end)+p_payout,2);
  v_debit_after:=round(v_balance-(case when p_is_free then 0 else v_bet end),2);
  update public.member_accounts set balance=v_balance_after,updated_at=now() where username=p_username;
  if not p_is_free then
    insert into public.member_balance_ledger(username,amount,balance_after,entry_type,reference,metadata)
    values(p_username,-v_bet,v_debit_after,'slot_wager',p_request_id::text,
      jsonb_build_object('game','thunder_slot','stake',v_bet));
  end if;
  if p_payout>0 then
    insert into public.member_balance_ledger(username,amount,balance_after,entry_type,reference,metadata)
    values(p_username,p_payout,v_balance_after,'slot_payout',p_request_id::text,
      jsonb_build_object('game','thunder_slot'));
  end if;

  if not p_is_free and p_free_award=10 then
    v_free:=v_free+10;
    v_free_bet:=v_bet;
  elsif v_free=0 then
    v_free_bet:=0;
  end if;
  update public.member_thunder_slot_state set free_spins=v_free,free_bet=v_free_bet,updated_at=now()
  where username=p_username;
  insert into public.member_thunder_slot_spins(request_id,username,stake,payout,outcome,balance_after,free_spins_after)
  values(p_request_id,p_username,v_bet,p_payout,p_outcome,v_balance_after,v_free);
  return jsonb_build_object('ok',true,'balance',v_balance_after,'payout',p_payout,
    'freeSpins',v_free,'freeBet',v_free_bet,'outcome',p_outcome);
end $$;

revoke all on function public.member_play_thunder_slot(text,uuid,numeric,numeric,integer,boolean,jsonb)
  from public, anon, authenticated;
grant execute on function public.member_play_thunder_slot(text,uuid,numeric,numeric,integer,boolean,jsonb)
  to service_role;
