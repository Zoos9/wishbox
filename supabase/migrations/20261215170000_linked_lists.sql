-- Remember which Amazon wish list a Wishbox list was imported from, so its
-- owner can tap "Check for new items" later instead of copying the link again.
--
-- Only the people who can edit that Wishbox list (its owner, or a kid's
-- managers / the kid once they have a login) can see or change the link.
-- Nothing here touches claims, so the surprise shield is unchanged.

create table public.linked_lists (
  id              uuid primary key default gen_random_uuid(),
  family_id       uuid not null references public.families (id) on delete cascade,
  owner_id        uuid references auth.users (id) on delete cascade,
  kid_id          uuid references public.kids (id) on delete cascade,
  url             text not null check (url ~* '^https://' and char_length(url) <= 500),
  name            text check (name is null or char_length(name) <= 100),
  occasion        text not null default 'anytime' check (occasion in ('christmas', 'birthday', 'anytime')),
  last_checked_at timestamptz not null default now(),
  created_by      uuid not null default auth.uid() references auth.users (id),
  created_at      timestamptz not null default now(),
  constraint linked_lists_one_list check ((owner_id is null) <> (kid_id is null))
);
-- One link per Amazon list per Wishbox list.
create unique index linked_lists_unique on public.linked_lists (family_id, coalesce(owner_id, kid_id), url);
create index linked_lists_owner_idx on public.linked_lists (owner_id);
create index linked_lists_kid_idx on public.linked_lists (kid_id);

-- A link stays with the Wishbox list it was made for.
create or replace function public.linked_lists_lock()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.family_id is distinct from old.family_id
     or new.owner_id is distinct from old.owner_id
     or new.kid_id is distinct from old.kid_id
     or new.created_by is distinct from old.created_by then
    raise exception 'A linked list cannot be moved to another list';
  end if;
  return new;
end;
$$;
create trigger linked_lists_lock before update on public.linked_lists
  for each row execute function public.linked_lists_lock();

alter table public.linked_lists enable row level security;

create policy linked_lists_select on public.linked_lists for select to authenticated
  using (public.is_family_member(family_id) and public.can_manage_list(owner_id, kid_id));
create policy linked_lists_insert on public.linked_lists for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.is_family_member(family_id)
    and public.can_manage_list(owner_id, kid_id)
    and (kid_id is null or public.kid_family(kid_id) = family_id)
  );
create policy linked_lists_update on public.linked_lists for update to authenticated
  using (public.can_manage_list(owner_id, kid_id))
  with check (public.can_manage_list(owner_id, kid_id));
create policy linked_lists_delete on public.linked_lists for delete to authenticated
  using (public.can_manage_list(owner_id, kid_id));

grant select, insert, update, delete on public.linked_lists to authenticated;

-- Deliberately NOT tracked: which wish came from which Amazon list, or what
-- has left an Amazon list. Amazon hides bought items from visitors, so
-- "gone from Amazon" would tell a list owner what was bought for them.
-- A check only ever adds new wishes.
