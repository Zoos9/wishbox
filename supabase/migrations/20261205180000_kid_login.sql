-- Giving a kid their own login. A manager makes a one-time link; the kid opens
-- it, signs in with their own email, and the kid profile becomes theirs. From
-- then on the surprise shield hides claims on that list from the kid.

create table public.kid_link_codes (
  kid_id     uuid primary key references public.kids (id) on delete cascade,
  code       text not null unique,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);
alter table public.kid_link_codes enable row level security;
create policy kid_link_codes_select on public.kid_link_codes for select to authenticated
  using (public.is_kid_manager(kid_id));
grant select on public.kid_link_codes to authenticated;

create or replace function public.make_kid_link(p_kid uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_code text := public.new_invite_code();
begin
  if not public.is_kid_manager(p_kid) then raise exception 'Only the people who manage this list can do that'; end if;
  if exists (select 1 from public.kids where id = p_kid and linked_user_id is not null) then
    raise exception 'This kid already has a login';
  end if;
  insert into public.kid_link_codes (kid_id, code, created_by) values (p_kid, v_code, auth.uid())
    on conflict (kid_id) do update set code = excluded.code, created_by = excluded.created_by, created_at = now();
  return v_code;
end;
$$;

create or replace function public.kid_link_preview(p_code text)
returns table (kid_name text, family_name text)
language sql stable security definer set search_path = '' as $$
  select k.name, f.name
  from public.kid_link_codes c
  join public.kids k on k.id = c.kid_id
  join public.families f on f.id = k.family_id
  where c.code = p_code and k.linked_user_id is null;
$$;

create or replace function public.claim_kid_link(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_kid public.kids;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select k.* into v_kid
  from public.kid_link_codes c join public.kids k on k.id = c.kid_id
  where c.code = p_code;
  if v_kid.id is null then raise exception 'That link is not valid any more'; end if;
  if v_kid.linked_user_id is not null then raise exception 'This list already has a login'; end if;
  if exists (select 1 from public.kid_managers where kid_id = v_kid.id and user_id = auth.uid()) then
    raise exception 'You manage this list. Open the link on the kid''s own phone, signed in with their email.';
  end if;
  update public.kids set linked_user_id = auth.uid() where id = v_kid.id;
  insert into public.family_members (family_id, user_id, role) values (v_kid.family_id, auth.uid(), 'member')
    on conflict do nothing;
  update public.profiles set display_name = v_kid.name, color = v_kid.color, birthday = coalesce(birthday, v_kid.birthday)
    where id = auth.uid() and display_name = '';
  delete from public.kid_link_codes where kid_id = v_kid.id;
  return v_kid.family_id;
end;
$$;

revoke execute on function public.make_kid_link(uuid), public.kid_link_preview(text), public.claim_kid_link(text) from public, anon;
grant execute on function public.kid_link_preview(text) to anon, authenticated;
grant execute on function public.make_kid_link(uuid), public.claim_kid_link(text) to authenticated;
