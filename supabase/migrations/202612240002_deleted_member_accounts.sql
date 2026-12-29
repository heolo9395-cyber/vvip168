create table if not exists public.deleted_member_accounts (
  username text primary key,
  deleted_at timestamptz not null default now()
);

alter table public.deleted_member_accounts enable row level security;
revoke all on public.deleted_member_accounts from anon, authenticated;
grant all on public.deleted_member_accounts to service_role;
