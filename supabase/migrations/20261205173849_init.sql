-- Wishbox schema and the "surprise shield" rules.
--
-- The one rule that matters: nobody can ever read claims (or group gifts) on a
-- wish that is on their own list. That is enforced here, by row-level security,
-- not by the app. Kids' lists are the exception by design: a kid has no login,
-- so the grown-ups who manage the list can see what is claimed, until the kid
-- gets a login of their own (kids.linked_user_id), which turns the shield on.

create extension if not exists pgcrypto with schema extensions;

-------------------------------------------------------------------------------
-- Tables
-------------------------------------------------------------------------------

create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 40),
  color        text not null default '#FFC94A' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  birthday     date,
  created_at   timestamptz not null default now()
);

create table public.families (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 60),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.family_members (
  family_id uuid not null references public.families (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  role      text not null default 'member' check (role in ('admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (family_id, user_id)
);
create index family_members_user_idx on public.family_members (user_id);

-- Kept apart from families so ordinary members can't read the invite code.
create table public.family_invites (
  family_id  uuid primary key references public.families (id) on delete cascade,
  code       text not null unique,
  created_at timestamptz not null default now()
);

create table public.kids (
  id             uuid primary key default gen_random_uuid(),
  family_id      uuid not null references public.families (id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 40),
  birthday       date,
  color          text not null default '#D5F5EA' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  linked_user_id uuid references auth.users (id) on delete set null,
  created_by     uuid not null references auth.users (id),
  created_at     timestamptz not null default now()
);
create index kids_family_idx on public.kids (family_id);

create table public.kid_managers (
  kid_id  uuid not null references public.kids (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (kid_id, user_id)
);
create index kid_managers_user_idx on public.kid_managers (user_id);

create table public.items (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families (id) on delete cascade,
  owner_id    uuid references auth.users (id) on delete cascade,  -- an adult's own list
  kid_id      uuid references public.kids (id) on delete cascade, -- or a kid's list
  title       text not null check (char_length(title) between 1 and 200),
  url         text check (url is null or url ~* '^https?://'),
  image_url   text check (image_url is null or image_url ~* '^https?://'),
  store       text check (store is null or char_length(store) <= 60),
  price       numeric(10, 2) check (price is null or price >= 0),
  quantity    int not null default 1 check (quantity between 1 and 99),
  hearts      smallint not null default 2 check (hearts between 1 and 3),
  occasion    text not null default 'anytime' check (occasion in ('christmas', 'birthday', 'anytime')),
  note        text check (note is null or char_length(note) <= 500),
  sort_order  double precision not null default extract(epoch from now()),
  deleted_at  timestamptz,
  created_by  uuid not null default auth.uid() references auth.users (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint items_one_list check ((owner_id is null) <> (kid_id is null))
);
create index items_family_idx on public.items (family_id);
create index items_owner_idx on public.items (owner_id);
create index items_kid_idx on public.items (kid_id);

create table public.claims (
  id         uuid primary key default gen_random_uuid(),
  item_id    uuid not null references public.items (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  status     text not null default 'planned' check (status in ('planned', 'bought')),
  quantity   int not null default 1 check (quantity between 1 and 99),
  wrapped    boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (item_id, user_id)
);
create index claims_user_idx on public.claims (user_id);

-- A group gift: one organizer buys, others chip in. No payment tracking:
-- amounts are pledges so people can see the total, nothing more.
create table public.gift_groups (
  id            uuid primary key default gen_random_uuid(),
  item_id       uuid not null unique references public.items (id) on delete cascade,
  organizer_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  target_amount numeric(10, 2) check (target_amount is null or target_amount >= 0),
  note          text check (note is null or char_length(note) <= 500),
  status        text not null default 'open' check (status in ('open', 'bought')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.gift_group_members (
  group_id   uuid not null references public.gift_groups (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  amount     numeric(10, 2) check (amount is null or amount >= 0),
  status     text not null default 'invited' check (status in ('invited', 'in', 'out')),
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index gift_group_members_user_idx on public.gift_group_members (user_id);

-------------------------------------------------------------------------------
-- Helper functions (security definer so policies don't recurse)
-------------------------------------------------------------------------------

create or replace function public.is_family_member(p_family uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.family_members
    where family_id = p_family and user_id = auth.uid()
  );
$$;

create or replace function public.is_family_admin(p_family uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.family_members
    where family_id = p_family and user_id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.shares_family_with(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.family_members a
    join public.family_members b on b.family_id = a.family_id
    where a.user_id = auth.uid() and b.user_id = p_user
  );
$$;

create or replace function public.is_kid_manager(p_kid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.kid_managers
    where kid_id = p_kid and user_id = auth.uid()
  );
$$;

create or replace function public.kid_family(p_kid uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select family_id from public.kids where id = p_kid;
$$;

-- Can the current user add to / edit this list?
create or replace function public.can_manage_list(p_owner uuid, p_kid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when p_owner is not null then p_owner = auth.uid()
    when p_kid is not null then exists (
      select 1 from public.kids k
      where k.id = p_kid
        and (k.linked_user_id = auth.uid()
             or exists (select 1 from public.kid_managers m
                        where m.kid_id = k.id and m.user_id = auth.uid()))
    )
    else false
  end;
$$;

-- THE SURPRISE SHIELD. May p_user see claims and group gifts on p_item?
-- Yes only if they are in the item's family AND the item is not on their own
-- list AND it is not on a kid list that is linked to their login.
create or replace function public.can_see_claims_as(p_item uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null and exists (
    select 1
    from public.items i
    join public.family_members fm
      on fm.family_id = i.family_id and fm.user_id = p_user
    left join public.kids k on k.id = i.kid_id
    where i.id = p_item
      and i.owner_id is distinct from p_user
      and k.linked_user_id is distinct from p_user
  );
$$;

create or replace function public.can_see_claims(p_item uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_see_claims_as(p_item, auth.uid());
$$;

create or replace function public.group_item(p_group uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select item_id from public.gift_groups where id = p_group;
$$;

create or replace function public.is_group_organizer(p_group uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.gift_groups where id = p_group and organizer_id = auth.uid());
$$;

-------------------------------------------------------------------------------
-- Triggers
-------------------------------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger items_touch before update on public.items
  for each row execute function public.touch_updated_at();
create trigger claims_touch before update on public.claims
  for each row execute function public.touch_updated_at();
create trigger gift_groups_touch before update on public.gift_groups
  for each row execute function public.touch_updated_at();

-- A wish can't be moved to another list or family after it's made.
create or replace function public.items_lock_list()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.family_id is distinct from old.family_id
     or new.owner_id is distinct from old.owner_id
     or new.kid_id is distinct from old.kid_id
     or new.created_by is distinct from old.created_by then
    raise exception 'A wish cannot be moved to another list';
  end if;
  return new;
end;
$$;
create trigger items_lock before update on public.items
  for each row execute function public.items_lock_list();

-- Claims can't be moved to another wish or person.
create or replace function public.claims_lock()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.item_id is distinct from old.item_id or new.user_id is distinct from old.user_id then
    raise exception 'A claim cannot be moved';
  end if;
  return new;
end;
$$;
create trigger claims_lock before update on public.claims
  for each row execute function public.claims_lock();

create or replace function public.gift_groups_lock()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.item_id is distinct from old.item_id then
    raise exception 'A group gift cannot be moved';
  end if;
  return new;
end;
$$;
create trigger gift_groups_lock before update on public.gift_groups
  for each row execute function public.gift_groups_lock();

-- Profile row for every new login.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-------------------------------------------------------------------------------
-- Row-level security
-------------------------------------------------------------------------------

alter table public.profiles           enable row level security;
alter table public.families           enable row level security;
alter table public.family_members     enable row level security;
alter table public.family_invites     enable row level security;
alter table public.kids               enable row level security;
alter table public.kid_managers       enable row level security;
alter table public.items              enable row level security;
alter table public.claims             enable row level security;
alter table public.gift_groups        enable row level security;
alter table public.gift_group_members enable row level security;

-- profiles
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_family_with(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- families (created through create_family())
create policy families_select on public.families for select to authenticated
  using (public.is_family_member(id));
create policy families_update on public.families for update to authenticated
  using (public.is_family_admin(id)) with check (public.is_family_admin(id));

-- family_members (joined through join_family())
create policy family_members_select on public.family_members for select to authenticated
  using (public.is_family_member(family_id));
create policy family_members_delete on public.family_members for delete to authenticated
  using (user_id = auth.uid() or public.is_family_admin(family_id));

-- family_invites: admins only
create policy family_invites_select on public.family_invites for select to authenticated
  using (public.is_family_admin(family_id));

-- kids (created through create_kid())
create policy kids_select on public.kids for select to authenticated
  using (public.is_family_member(family_id));
create policy kids_update on public.kids for update to authenticated
  using (public.is_kid_manager(id))
  with check (public.is_kid_manager(id) and public.is_family_member(family_id));
create policy kids_delete on public.kids for delete to authenticated
  using (public.is_kid_manager(id));

-- kid_managers
create policy kid_managers_select on public.kid_managers for select to authenticated
  using (public.is_family_member(public.kid_family(kid_id)));
create policy kid_managers_insert on public.kid_managers for insert to authenticated
  with check (
    public.is_kid_manager(kid_id)
    and exists (select 1 from public.family_members fm
                where fm.family_id = public.kid_family(kid_id) and fm.user_id = kid_managers.user_id)
  );
create policy kid_managers_delete on public.kid_managers for delete to authenticated
  using (public.is_kid_manager(kid_id));

-- items: everyone in the family can see every wish; only the list's owner
-- (or a kid's managers) can add or change them. No hard deletes: removing a
-- wish sets deleted_at, so givers who already bought it get told.
create policy items_select on public.items for select to authenticated
  using (public.is_family_member(family_id));
create policy items_insert on public.items for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.is_family_member(family_id)
    and public.can_manage_list(owner_id, kid_id)
    and (kid_id is null or public.kid_family(kid_id) = family_id)
  );
create policy items_update on public.items for update to authenticated
  using (public.can_manage_list(owner_id, kid_id))
  with check (public.can_manage_list(owner_id, kid_id));

-- claims: the surprise shield
create policy claims_select on public.claims for select to authenticated
  using (public.can_see_claims(item_id));
create policy claims_insert on public.claims for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.can_see_claims(item_id)
    and exists (select 1 from public.items i where i.id = item_id and i.deleted_at is null)
  );
create policy claims_update on public.claims for update to authenticated
  using (user_id = auth.uid() and public.can_see_claims(item_id))
  with check (user_id = auth.uid() and public.can_see_claims(item_id));
create policy claims_delete on public.claims for delete to authenticated
  using (user_id = auth.uid());

-- gift_groups: same shield
create policy gift_groups_select on public.gift_groups for select to authenticated
  using (public.can_see_claims(item_id));
create policy gift_groups_insert on public.gift_groups for insert to authenticated
  with check (
    organizer_id = auth.uid()
    and public.can_see_claims(item_id)
    and exists (select 1 from public.items i where i.id = item_id and i.deleted_at is null)
  );
create policy gift_groups_update on public.gift_groups for update to authenticated
  using (organizer_id = auth.uid() and public.can_see_claims(item_id))
  with check (organizer_id = auth.uid() and public.can_see_claims(item_id));
create policy gift_groups_delete on public.gift_groups for delete to authenticated
  using (organizer_id = auth.uid());

-- gift_group_members: visible with the group; the organizer can invite anyone
-- who is allowed to see the group (never the recipient); people can join or
-- leave themselves.
create policy ggm_select on public.gift_group_members for select to authenticated
  using (public.can_see_claims(public.group_item(group_id)));
create policy ggm_insert on public.gift_group_members for insert to authenticated
  with check (
    public.can_see_claims(public.group_item(group_id))
    and public.can_see_claims_as(public.group_item(group_id), user_id)
    and (user_id = auth.uid() or public.is_group_organizer(group_id))
  );
create policy ggm_update on public.gift_group_members for update to authenticated
  using ((user_id = auth.uid() or public.is_group_organizer(group_id))
         and public.can_see_claims(public.group_item(group_id)))
  with check ((user_id = auth.uid() or public.is_group_organizer(group_id))
              and public.can_see_claims(public.group_item(group_id)));
create policy ggm_delete on public.gift_group_members for delete to authenticated
  using (user_id = auth.uid() or public.is_group_organizer(group_id));

-------------------------------------------------------------------------------
-- RPCs
-------------------------------------------------------------------------------

create or replace function public.new_invite_code()
returns text language sql volatile set search_path = '' as $$
  select translate(encode(extensions.gen_random_bytes(12), 'base64'), '+/=', '-_');
$$;

create or replace function public.create_family(p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  insert into public.families (name, created_by) values (trim(p_name), auth.uid())
    returning id into v_id;
  insert into public.family_members (family_id, user_id, role) values (v_id, auth.uid(), 'admin');
  insert into public.family_invites (family_id, code) values (v_id, public.new_invite_code());
  return v_id;
end;
$$;

-- What the join screen shows before you sign in: family name and who invited.
create or replace function public.invite_preview(p_code text)
returns table (family_name text, inviter_name text)
language sql stable security definer set search_path = '' as $$
  select f.name, coalesce(nullif(p.display_name, ''), 'Someone')
  from public.family_invites fi
  join public.families f on f.id = fi.family_id
  left join public.profiles p on p.id = f.created_by
  where fi.code = p_code;
$$;

create or replace function public.join_family(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_family uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select family_id into v_family from public.family_invites where code = p_code;
  if v_family is null then raise exception 'That invite link is not valid any more'; end if;
  insert into public.family_members (family_id, user_id, role)
    values (v_family, auth.uid(), 'member')
    on conflict do nothing;
  return v_family;
end;
$$;

create or replace function public.rotate_invite(p_family uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_code text := public.new_invite_code();
begin
  if not public.is_family_admin(p_family) then raise exception 'Only family admins can do that'; end if;
  update public.family_invites set code = v_code, created_at = now() where family_id = p_family;
  return v_code;
end;
$$;

create or replace function public.create_kid(
  p_family uuid, p_name text, p_birthday date, p_color text, p_managers uuid[]
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not public.is_family_member(p_family) then raise exception 'Not in this family'; end if;
  insert into public.kids (family_id, name, birthday, color, created_by)
    values (p_family, trim(p_name), p_birthday, coalesce(p_color, '#D5F5EA'), auth.uid())
    returning id into v_id;
  insert into public.kid_managers (kid_id, user_id)
    select v_id, m.user_id
    from public.family_members m
    where m.family_id = p_family
      and (m.user_id = auth.uid() or m.user_id = any (coalesce(p_managers, '{}')))
  on conflict do nothing;
  return v_id;
end;
$$;

-------------------------------------------------------------------------------
-- Grants
-------------------------------------------------------------------------------

revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon, public;
grant execute on function public.invite_preview(text) to anon, authenticated;
grant execute on function
  public.create_family(text), public.join_family(text), public.rotate_invite(uuid),
  public.create_kid(uuid, text, date, text, uuid[]),
  public.is_family_member(uuid), public.is_family_admin(uuid), public.shares_family_with(uuid),
  public.is_kid_manager(uuid), public.kid_family(uuid), public.can_manage_list(uuid, uuid),
  public.can_see_claims(uuid), public.can_see_claims_as(uuid, uuid), public.group_item(uuid),
  public.is_group_organizer(uuid)
  to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;

-- Live updates for the screens that change while you look at them.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.items, public.claims, public.gift_groups, public.gift_group_members;
  end if;
end;
$$;
