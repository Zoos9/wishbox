-- The thank-you list is for everyone, not just parents: a gift is either for a
-- kid I manage (as before) or one I was given myself. My own gifts are private
-- to me: nobody else in the family can see them or their photos.

alter table public.received_gifts
  alter column kid_id drop not null,
  add column owner_id uuid references auth.users (id) on delete cascade,
  add constraint received_gifts_one_person check ((owner_id is null) <> (kid_id is null));
create index received_gifts_owner_idx on public.received_gifts (owner_id);

create or replace function public.can_see_received(p_owner uuid, p_kid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(p_owner = auth.uid(), false) or (p_kid is not null and public.is_kid_manager(p_kid));
$$;
revoke execute on function public.can_see_received(uuid, uuid) from anon, public;
grant execute on function public.can_see_received(uuid, uuid) to authenticated;

drop policy received_gifts_select on public.received_gifts;
drop policy received_gifts_insert on public.received_gifts;
drop policy received_gifts_update on public.received_gifts;
drop policy received_gifts_delete on public.received_gifts;

create policy received_gifts_select on public.received_gifts for select to authenticated
  using (public.can_see_received(owner_id, kid_id));
create policy received_gifts_insert on public.received_gifts for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.is_family_member(family_id)
    and public.can_see_received(owner_id, kid_id)
    and (kid_id is null or public.kid_family(kid_id) = family_id)
  );
-- A gift can move between me and the kids I manage (tapped the wrong name).
create policy received_gifts_update on public.received_gifts for update to authenticated
  using (public.can_see_received(owner_id, kid_id))
  with check (
    public.can_see_received(owner_id, kid_id)
    and (kid_id is null or public.kid_family(kid_id) = family_id)
  );
create policy received_gifts_delete on public.received_gifts for delete to authenticated
  using (public.can_see_received(owner_id, kid_id));

create or replace function public.can_see_gift_photo(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.owns_gift_photo(p_path) or exists (
    select 1 from public.received_gifts g
    where g.photo_path = p_path and public.can_see_received(g.owner_id, g.kid_id)
  );
$$;
