-- Tomboom member mines support
alter table public.member_mines_rounds drop constraint if exists member_mines_rounds_game_check;
alter table public.member_mines_rounds add constraint member_mines_rounds_game_check check (game in ('caishen_mines','mines_battle','tomboom'));
alter table public.member_mines_rounds drop constraint if exists member_mines_rounds_stake_check;
alter table public.member_mines_rounds add constraint member_mines_rounds_stake_check check (
  (game='tomboom' and stake >= 1 and stake <= 100) or
  (game in ('caishen_mines','mines_battle') and stake >= 10 and stake <= 10000)
);
create or replace function public.member_mines_transaction(
  p_username text, p_game text, p_request_id uuid, p_action text,
  p_amount numeric, p_mines integer, p_safe integer
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_round public.member_mines_rounds%rowtype;
  v_balance numeric(18,2);
  v_limit numeric(18,2);
begin
  if p_game not in ('caishen_mines','mines_battle','tomboom') or p_action not in ('wager','cashout') or p_request_id is null then raise exception 'invalid mines request'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_username,0));
  select balance into v_balance from member_accounts where username=p_username for update;
  if not found then raise exception 'member not found'; end if;
  if p_action='wager' then
    if (p_game='tomboom' and (p_amount<1 or p_amount>100)) or (p_game<>'tomboom' and (p_amount<10 or p_amount>10000)) or p_mines not between 1 and 24 then raise exception 'invalid mines wager'; end if;
    select * into v_round from member_mines_rounds where request_id=p_request_id;
    if found then
      if v_round.username<>p_username or v_round.game<>p_game then raise exception 'mines request id conflict'; end if;
      return jsonb_build_object('ok',true,'duplicate',true,'balance',v_balance,'stake',v_round.stake);
    end if;
    if v_balance<p_amount then raise exception 'insufficient balance'; end if;
    v_balance:=round(v_balance-p_amount,2);
    update member_accounts set balance=v_balance,updated_at=now() where username=p_username;
    insert into member_balance_ledger(username,amount,balance_after,entry_type,reference,metadata)
      values(p_username,-p_amount,v_balance,'game_wager',p_request_id::text,jsonb_build_object('game',p_game,'mines',p_mines));
    insert into member_mines_rounds(request_id,username,game,stake,mines,balance_after)
      values(p_request_id,p_username,p_game,round(p_amount,2),p_mines,v_balance);
    return jsonb_build_object('ok',true,'balance',v_balance,'stake',round(p_amount,2));
  end if;
  select * into v_round from member_mines_rounds where request_id=p_request_id and username=p_username and game=p_game for update;
  if not found then raise exception 'mines round not found'; end if;
  if v_round.status='cashed_out' then return jsonb_build_object('ok',true,'duplicate',true,'balance',v_balance,'payout',v_round.payout); end if;
  if p_safe not between 1 and 25-v_round.mines then raise exception 'invalid mines cashout'; end if;
  v_limit:=v_round.stake*0.97;
  for i in 0..p_safe-1 loop v_limit:=v_limit*(25-i)/(25-v_round.mines-i); end loop;
  if p_amount<0 or p_amount>round(v_limit,2) then raise exception 'invalid mines payout'; end if;
  v_balance:=round(v_balance+p_amount,2);
  update member_accounts set balance=v_balance,updated_at=now() where username=p_username;
  if p_amount>0 then
    insert into member_balance_ledger(username,amount,balance_after,entry_type,reference,metadata)
      values(p_username,p_amount,v_balance,'game_payout',p_request_id::text,jsonb_build_object('game',p_game,'mines',v_round.mines,'safe',p_safe));
  end if;
  update member_mines_rounds set status='cashed_out',payout=round(p_amount,2),balance_after=v_balance,settled_at=now() where request_id=p_request_id;
  return jsonb_build_object('ok',true,'balance',v_balance,'payout',round(p_amount,2));
end $$;
revoke all on function public.member_mines_transaction(text,text,uuid,text,numeric,integer,integer) from public,anon,authenticated;
grant execute on function public.member_mines_transaction(text,text,uuid,text,numeric,integer,integer) to service_role;
