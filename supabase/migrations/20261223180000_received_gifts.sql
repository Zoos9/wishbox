-- The thank-you list: presents a kid was given, who each one was from, and
-- whether the thank-you has gone out. A parent snaps a photo, taps the kid and
-- the giver, and ticks it off later.
--
-- Private to the kid's managers. Nobody else in the family sees the list or the
-- photos, and it says nothing about claims, so the surprise shield is untouched.

create table public.received_gifts (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families (id) on delete cascade,
  kid_id      uuid not null references public.kids (id) on delete cascade,
  -- Free text, so it can be a neighbour, a teacher or "Jo & Sarah".
  from_name   text check (from_name is null or char_length(trim(from_name)) between 1 and 120),
  title       text check (title is null or char_length(trim(title)) between 1 and 200),
  photo_path  text check (photo_path is null or char_length(photo_path) <= 200),
  note        text check (note is null or char_length(note) <= 500),
  received_on date not null default current_date,
  thanked_at  timestamptz,
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint received_gifts_something check (title is not null or photo_path is not null)
);
create index received_gifts_family_idx on public.received_gifts (family_id);
create index received_gifts_kid_idx on public.received_gifts (kid_id);
create index received_gifts_photo_idx on public.received_gifts (photo_path);

create trigger received_gifts_touch before update on public.received_gifts
  for each row execute function public.touch_updated_at();

-- Photos live at <family>/<who took it>/<random>.jpg. A gift can only point at
-- a photo its writer took: otherwise pointing at someone else's photo would be
-- a way to open it (see can_see_gift_photo).
create or replace function public.received_gifts_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.family_id is distinct from old.family_id
       or (new.created_by is distinct from old.created_by and new.created_by is not null) then
      raise exception 'A gift cannot be moved to another family or person';
    end if;
    if new.photo_path is not distinct from old.photo_path then return new; end if;
  end if;
  if new.photo_path is not null
     and new.photo_path not like new.family_id::text || '/' || auth.uid()::text || '/%' then
    raise exception 'That photo belongs to someone else';
  end if;
  return new;
end;
$$;
create trigger received_gifts_guard before insert or update on public.received_gifts
  for each row execute function public.received_gifts_guard();

alter table public.received_gifts enable row level security;

create policy received_gifts_select on public.received_gifts for select to authenticated
  using (public.is_kid_manager(kid_id));
create policy received_gifts_insert on public.received_gifts for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.is_kid_manager(kid_id)
    and public.kid_family(kid_id) = family_id
  );
-- A gift can move to another kid I manage (tapped the wrong name).
create policy received_gifts_update on public.received_gifts for update to authenticated
  using (public.is_kid_manager(kid_id))
  with check (public.is_kid_manager(kid_id) and public.kid_family(kid_id) = family_id);
create policy received_gifts_delete on public.received_gifts for delete to authenticated
  using (public.is_kid_manager(kid_id));

revoke all on public.received_gifts from anon;
grant select, insert, update, delete on public.received_gifts to authenticated;

-------------------------------------------------------------------------------
-- Photos: a private bucket, opened with short-lived signed links
-------------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gift-photos', 'gift-photos', false, 2097152, array['image/jpeg'])
on conflict (id) do nothing;

create or replace function public.owns_gift_photo(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.family_members fm
    where fm.user_id = auth.uid()
      and p_path like fm.family_id::text || '/' || auth.uid()::text || '/%'
  );
$$;

create or replace function public.can_see_gift_photo(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.owns_gift_photo(p_path) or exists (
    select 1 from public.received_gifts g
    where g.photo_path = p_path and public.is_kid_manager(g.kid_id)
  );
$$;

revoke execute on function public.owns_gift_photo(text), public.can_see_gift_photo(text) from anon, public;
grant execute on function public.owns_gift_photo(text), public.can_see_gift_photo(text) to authenticated;

create policy gift_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'gift-photos' and public.owns_gift_photo(name));
create policy gift_photos_select on storage.objects for select to authenticated
  using (bucket_id = 'gift-photos' and public.can_see_gift_photo(name));
create policy gift_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'gift-photos' and public.can_see_gift_photo(name));

-------------------------------------------------------------------------------
-- What photo naming has cost today, so the name-gift function can stop at its
-- daily limit. Only the server can read or change it.
-------------------------------------------------------------------------------

create table public.ai_spend (
  day     date primary key,
  dollars numeric(12, 6) not null default 0,
  calls   int not null default 0
);
alter table public.ai_spend enable row level security;

-- Set aside the most a call could cost, before making it. False = over the
-- limit, don't call. One statement, so two photos at once can't both squeeze in.
create or replace function public.ai_reserve(p_dollars numeric, p_cap numeric)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_day date := (now() at time zone 'utc')::date;
begin
  if p_dollars > p_cap then return false; end if;
  insert into public.ai_spend as s (day, dollars, calls) values (v_day, p_dollars, 1)
    on conflict (day) do update set dollars = s.dollars + excluded.dollars, calls = s.calls + 1
    where s.dollars + excluded.dollars <= p_cap;
  return found;
end;
$$;

-- Afterwards, hand back what the call didn't use.
create or replace function public.ai_refund(p_dollars numeric)
returns void language sql security definer set search_path = '' as $$
  update public.ai_spend set dollars = greatest(0, dollars - p_dollars)
  where day = (now() at time zone 'utc')::date;
$$;

revoke all on public.ai_spend from anon, authenticated;
revoke execute on function public.ai_reserve(numeric, numeric), public.ai_refund(numeric) from public, anon, authenticated;
grant execute on function public.ai_reserve(numeric, numeric), public.ai_refund(numeric) to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.received_gifts;
  end if;
end;
$$;
