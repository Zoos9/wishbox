-- One-time sign-in passes, so an iPhone home-screen app (which has its own
-- storage, separate from Safari) can sign in with one tap right after
-- install. Safari copies a pass to the clipboard; the installed app reads it.
-- Only the `account` edge function (service role) touches this table.
create table public.signin_passes (
  code_hash  text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index signin_passes_user on public.signin_passes (user_id);
alter table public.signin_passes enable row level security;
revoke all on public.signin_passes from anon, authenticated;
