-- Gifts bought (or planned) for someone that aren't on their wish list:
-- "I got Mia a scarf". They count as a gift from that person in Gift finder,
-- on Home and in My shopping, just like a claimed wish.
--
-- Same surprise shield as claims: the person the gift is for can never see it.
-- Everyone else in the family can (so nobody buys the same idea twice), and a
-- kid's managers see gifts for the kid until the kid gets a login of their own.

create table public.off_list_gifts (
  id         uuid primary key default gen_random_uuid(),
  family_id  uuid not null references public.families (id) on delete cascade,
  giver_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  owner_id   uuid references auth.users (id) on delete cascade,  -- for an adult
  kid_id     uuid references public.kids (id) on delete cascade, -- or for a kid
  title      text not null check (char_length(trim(title)) between 1 and 200),
  note       text check (note is null or char_length(note) <= 500),
  occasion   text not null default 'christmas' check (occasion in ('christmas', 'birthday', 'anytime')),
  status     text not null default 'bought' check (status in ('planned', 'bought')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint off_list_gifts_one_person check ((owner_id is null) <> (kid_id is null))
);
create index off_list_gifts_family_idx on public.off_list_gifts (family_id);
create index off_list_gifts_giver_idx on public.off_list_gifts (giver_id);
create index off_list_gifts_owner_idx on public.off_list_gifts (owner_id);
create index off_list_gifts_kid_idx on public.off_list_gifts (kid_id);

-- THE SURPRISE SHIELD for a whole list rather than one wish. May p_user see
-- gifts for this person? Only if p_user is in the family and is not the
-- person (an adult) or the kid's own login.
create or replace function public.can_see_gifts_for_as(p_family uuid, p_owner uuid, p_kid uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null
    and exists (select 1 from public.family_members fm where fm.family_id = p_family and fm.user_id = p_user)
    and case
      when p_owner is not null then p_owner is distinct from p_user
      when p_kid is not null then exists (
        select 1 from public.kids k
        where k.id = p_kid and k.family_id = p_family and k.linked_user_id is distinct from p_user)
      else false
    end;
$$;

create or replace function public.can_see_gifts_for(p_family uuid, p_owner uuid, p_kid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_see_gifts_for_as(p_family, p_owner, p_kid, auth.uid());
$$;

create trigger off_list_gifts_touch before update on public.off_list_gifts
  for each row execute function public.touch_updated_at();

-- A gift stays with the person it's for and the person who gave it.
create or replace function public.off_list_gifts_lock()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.family_id is distinct from old.family_id
     or new.giver_id is distinct from old.giver_id
     or new.owner_id is distinct from old.owner_id
     or new.kid_id is distinct from old.kid_id then
    raise exception 'A gift cannot be moved to someone else';
  end if;
  return new;
end;
$$;
create trigger off_list_gifts_lock before update on public.off_list_gifts
  for each row execute function public.off_list_gifts_lock();

alter table public.off_list_gifts enable row level security;

create policy off_list_gifts_select on public.off_list_gifts for select to authenticated
  using (public.can_see_gifts_for(family_id, owner_id, kid_id));
create policy off_list_gifts_insert on public.off_list_gifts for insert to authenticated
  with check (
    giver_id = auth.uid()
    and public.can_see_gifts_for(family_id, owner_id, kid_id)
    -- the person it's for has to be in this family too
    and (owner_id is null or exists (select 1 from public.family_members fm
                                     where fm.family_id = off_list_gifts.family_id and fm.user_id = owner_id))
  );
create policy off_list_gifts_update on public.off_list_gifts for update to authenticated
  using (giver_id = auth.uid() and public.can_see_gifts_for(family_id, owner_id, kid_id))
  with check (giver_id = auth.uid() and public.can_see_gifts_for(family_id, owner_id, kid_id));
create policy off_list_gifts_delete on public.off_list_gifts for delete to authenticated
  using (giver_id = auth.uid());

revoke all on public.off_list_gifts from anon;
grant select, insert, update, delete on public.off_list_gifts to authenticated;
revoke execute on function public.can_see_gifts_for_as(uuid, uuid, uuid, uuid), public.can_see_gifts_for(uuid, uuid, uuid) from anon, public;
grant execute on function public.can_see_gifts_for_as(uuid, uuid, uuid, uuid), public.can_see_gifts_for(uuid, uuid, uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.off_list_gifts;
  end if;
end;
$$;
