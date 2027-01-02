create or replace function public.member_play_pirate_penguin(
  p_username text,
  p_request_id uuid,
  p_stake numeric,
  p_payout numeric,
  p_outcome jsonb
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_existing public.member_slot_spins%rowtype;
  v_balance numeric(18,2);
  v_balance_after numeric(18,2);
  v_debit_after numeric(18,2);
begin
  if p_request_id is null or p_username is null or p_stake is null or p_stake < 0.01 or p_stake > 1500 or p_payout is null or p_payout < 0 or p_payout > round(p_stake*10000,2) or p_outcome is null then
    raise exception 'invalid pirate penguin spin';
  end if;
  select * into v_existing from public.member_slot_spins where request_id=p_request_id;
  if found then
    if v_existing.username<>p_username then raise exception 'slot request id conflict'; end if;
    return jsonb_build_object('ok',true,'duplicate',true,'balance',v_existing.balance_after,'payout',v_existing.payout,'outcome',v_existing.outcome);
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_username,0));
  select * into v_existing from public.member_slot_spins where request_id=p_request_id;
  if found then
    if v_existing.username<>p_username then raise exception 'slot request id conflict'; end if;
    return jsonb_build_object('ok',true,'duplicate',true,'balance',v_existing.balance_after,'payout',v_existing.payout,'outcome',v_existing.outcome);
  end if;
  select balance into v_balance from public.member_accounts where username=p_username for update;
  if not found then raise exception 'member not found'; end if;
  if v_balance<p_stake then raise exception 'insufficient balance'; end if;
  v_balance_after:=round(v_balance-p_stake+p_payout,2);
  v_debit_after:=round(v_balance-p_stake,2);
  update public.member_accounts set balance=v_balance_after,updated_at=now() where username=p_username;
  insert into public.member_balance_ledger(username,amount,balance_after,entry_type,reference,metadata)
  values(p_username,-p_stake,v_debit_after,'slot_wager',p_request_id::text,jsonb_build_object('game','pirate_penguin','stake',p_stake,'bet',p_outcome->'stake','buy',p_outcome->'buy'));
  if p_payout>0 then
    insert into public.member_balance_ledger(username,amount,balance_after,entry_type,reference,metadata)
    values(p_username,p_payout,v_balance_after,'slot_payout',p_request_id::text,jsonb_build_object('game','pirate_penguin'));
  end if;
  insert into public.member_slot_spins(request_id,username,stake,payout,outcome,balance_after,free_spins_after)
  values(p_request_id,p_username,p_stake,p_payout,p_outcome,v_balance_after,0);
  return jsonb_build_object('ok',true,'balance',v_balance_after,'payout',p_payout,'freeSpins',0,'outcome',p_outcome);
end;
$$;

revoke all on function public.member_play_pirate_penguin(text,uuid,numeric,numeric,jsonb) from public, anon, authenticated;
grant execute on function public.member_play_pirate_penguin(text,uuid,numeric,numeric,jsonb) to service_role;
