create table if not exists public.support_threads (
  id uuid primary key default gen_random_uuid(),
  member_username text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message text not null default '',
  last_sender text not null default '',
  member_unread_count integer not null default 0 check (member_unread_count >= 0),
  admin_unread_count integer not null default 0 check (admin_unread_count >= 0)
);

-- Permanent account tombstones survive deletion of the member profile and old client snapshots.
create table if not exists public.deleted_member_accounts (
  username text primary key,
  deleted_at timestamptz not null default now()
);

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.support_threads(id) on delete cascade,
  sender text not null check (sender in ('member', 'admin')),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists support_threads_updated_at_idx on public.support_threads(updated_at desc);
create index if not exists support_messages_thread_created_idx on public.support_messages(thread_id, created_at asc);

alter table public.support_threads enable row level security;
alter table public.support_messages enable row level security;
alter table public.deleted_member_accounts enable row level security;

-- All reads and writes go through the support-chat Edge Function using its server-only service role key.
revoke all on public.support_threads from anon, authenticated;
revoke all on public.support_messages from anon, authenticated;
grant all on public.support_threads to service_role;
grant all on public.support_messages to service_role;
revoke all on public.deleted_member_accounts from anon, authenticated;
grant all on public.deleted_member_accounts to service_role;
