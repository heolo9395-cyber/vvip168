create extension if not exists pgcrypto;

create table if not exists public.member_accounts (
  username text primary key,
  password_salt text not null,
  password_hash text not null,
  profile jsonb not null default '{}'::jsonb,
  balance numeric(18,2) not null default 0 check (balance >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.member_sessions (
  token_hash text primary key,
  username text not null references public.member_accounts(username) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists member_sessions_username_idx on public.member_sessions(username);

create table if not exists public.member_balance_ledger (
  id bigint generated always as identity primary key,
  username text not null references public.member_accounts(username),
  amount numeric(18,2) not null check (amount <> 0),
  balance_after numeric(18,2) not null check (balance_after >= 0),
  entry_type text not null,
  reference text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique(username, entry_type, reference)
);

create table if not exists public.member_transactions (
  id text primary key,
  username text not null references public.member_accounts(username),
  transaction_type text not null check (transaction_type in ('DEPOSIT','WITHDRAW')),
  amount numeric(18,2) not null check (amount > 0),
  status text not null default 'PENDING',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.member_accounts enable row level security;
alter table public.member_sessions enable row level security;
alter table public.member_balance_ledger enable row level security;
alter table public.member_transactions enable row level security;
revoke all on public.member_accounts, public.member_sessions, public.member_balance_ledger, public.member_transactions from anon, authenticated;
grant all on public.member_accounts, public.member_sessions, public.member_balance_ledger, public.member_transactions to service_role;

create or replace function public.member_apply_balance(p_username text, p_amount numeric, p_entry_type text, p_reference text, p_metadata jsonb default '{}'::jsonb)
returns table(balance numeric, duplicate boolean)
language plpgsql security definer set search_path = public
as $$
declare v_balance numeric(18,2); v_duplicate boolean;
begin
  if p_amount = 0 or p_entry_type = '' or p_reference = '' then raise exception 'invalid ledger entry'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_username, 0));
  select a.balance into v_balance from member_accounts a where a.username = p_username for update;
  if not found then raise exception 'member not found'; end if;
  select exists(select 1 from member_balance_ledger l where l.username=p_username and l.entry_type=p_entry_type and l.reference=p_reference) into v_duplicate;
  if v_duplicate then return query select v_balance, true; return; end if;
  if v_balance + p_amount < 0 then raise exception 'insufficient balance'; end if;
  v_balance := v_balance + p_amount;
  update member_accounts set balance=v_balance, updated_at=now() where username=p_username;
  insert into member_balance_ledger(username,amount,balance_after,entry_type,reference,metadata)
  values(p_username,p_amount,v_balance,p_entry_type,p_reference,coalesce(p_metadata,'{}'::jsonb));
  return query select v_balance, false;
end $$;
revoke all on function public.member_apply_balance(text,numeric,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.member_apply_balance(text,numeric,text,text,jsonb) to service_role;

create or replace function public.member_submit_transaction(p_username text, p_id text, p_type text, p_amount numeric, p_details jsonb default '{}'::jsonb)
returns table(balance numeric, duplicate boolean)
language plpgsql security definer set search_path = public
as $$
declare v_balance numeric(18,2); v_existing public.member_transactions%rowtype;
begin
  if p_type not in ('DEPOSIT','WITHDRAW') or p_amount <= 0 or p_id = '' then raise exception 'invalid transaction'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_username, 0));
  select a.balance into v_balance from member_accounts a where a.username=p_username for update;
  if not found then raise exception 'member not found'; end if;
  select * into v_existing from member_transactions where id=p_id;
  if found then
    if v_existing.username<>p_username or v_existing.transaction_type<>p_type or v_existing.amount<>p_amount then raise exception 'transaction id conflict'; end if;
    return query select v_balance, true; return;
  end if;
  if p_type='WITHDRAW' then
    if v_balance-p_amount<0 then raise exception 'insufficient balance'; end if;
    v_balance := v_balance-p_amount;
    update member_accounts set balance=v_balance,updated_at=now() where username=p_username;
    insert into member_balance_ledger(username,amount,balance_after,entry_type,reference,metadata)
    values(p_username,-p_amount,v_balance,'withdraw_request',p_id,jsonb_build_object('transaction_id',p_id));
  end if;
  insert into member_transactions(id,username,transaction_type,amount,details) values(p_id,p_username,p_type,p_amount,coalesce(p_details,'{}'::jsonb));
  return query select v_balance, false;
end $$;
revoke all on function public.member_submit_transaction(text,text,text,numeric,jsonb) from public, anon, authenticated;
grant execute on function public.member_submit_transaction(text,text,text,numeric,jsonb) to service_role;

create or replace function public.member_review_transaction(p_id text, p_approve boolean)
returns table(balance numeric, username text, status text)
language plpgsql security definer set search_path = public
as $$
declare v_tx public.member_transactions%rowtype; v_balance numeric(18,2); v_delta numeric(18,2):=0; v_status text;
begin
  select * into v_tx from member_transactions where id=p_id for update;
  if not found then raise exception 'transaction not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_tx.username, 0));
  select a.balance into v_balance from member_accounts a where a.username=v_tx.username for update;
  if v_tx.status <> 'PENDING' then return query select v_balance,v_tx.username,v_tx.status; return; end if;
  v_status := case when p_approve then 'APPROVED' else 'REJECTED' end;
  if p_approve and v_tx.transaction_type='DEPOSIT' then v_delta:=v_tx.amount; end if;
  if not p_approve and v_tx.transaction_type='WITHDRAW' then v_delta:=v_tx.amount; end if;
  if v_delta<>0 then
    v_balance:=v_balance+v_delta;
    update member_accounts set balance=v_balance,updated_at=now() where member_accounts.username=v_tx.username;
    insert into member_balance_ledger(username,amount,balance_after,entry_type,reference,metadata)
    values(v_tx.username,v_delta,v_balance,'transaction_review',p_id,jsonb_build_object('status',v_status));
  end if;
  update member_transactions set status=v_status where id=p_id;
  return query select v_balance,v_tx.username,v_status;
end $$;
revoke all on function public.member_review_transaction(text,boolean) from public, anon, authenticated;
grant execute on function public.member_review_transaction(text,boolean) to service_role;
