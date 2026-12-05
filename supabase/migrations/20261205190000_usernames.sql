-- Sign-in without email: everyone has a username and a 6-digit PIN.
-- Accounts are created by the "account" edge function (which checks the
-- invite link); behind the scenes the login is <username>@users.wishbox.invalid.

alter table public.profiles add column username text;
alter table public.profiles add constraint profiles_username_format
  check (username is null or username ~ '^[a-z0-9][a-z0-9._-]{2,19}$');
create unique index profiles_username_key on public.profiles (username);

-- Usernames can't be changed from the app (they are the login).
create or replace function public.profiles_lock_username()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.username is distinct from old.username and current_user = 'authenticated' then
    raise exception 'Usernames cannot be changed';
  end if;
  return new;
end;
$$;
create trigger profiles_lock_username before update on public.profiles
  for each row execute function public.profiles_lock_username();
