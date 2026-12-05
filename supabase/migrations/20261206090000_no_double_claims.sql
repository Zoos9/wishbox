-- Nobody can claim a wish that's already fully taken, even if two people tap
-- "I'll get this" at the same moment. Claimed units (claims + 1 for a group
-- gift) can never go past the wish's quantity.
--
-- The checks only run for people allowed to see claims on the wish, so the
-- list owner can't use the error to find out whether something was taken
-- (their insert is refused by the surprise shield instead).

create or replace function public.claims_no_double()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_qty   int;
  v_taken int;
begin
  if not public.can_see_claims(new.item_id) then
    return new;
  end if;
  -- Lock the wish so two claims at once are checked one after the other.
  select quantity into v_qty from public.items where id = new.item_id for update;
  select coalesce(sum(c.quantity), 0) into v_taken
    from public.claims c where c.item_id = new.item_id and c.id <> new.id;
  v_taken := v_taken + (select count(*) from public.gift_groups g where g.item_id = new.item_id);
  if v_taken + new.quantity > v_qty then
    raise exception 'already_taken' using hint = 'Someone just claimed this wish.';
  end if;
  return new;
end;
$$;

create trigger claims_no_double before insert or update of quantity on public.claims
  for each row execute function public.claims_no_double();

create or replace function public.gift_groups_no_double()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_qty   int;
  v_taken int;
begin
  if not public.can_see_claims(new.item_id) then
    return new;
  end if;
  select quantity into v_qty from public.items where id = new.item_id for update;
  select coalesce(sum(c.quantity), 0) into v_taken from public.claims c where c.item_id = new.item_id;
  if v_taken + 1 > v_qty then
    raise exception 'already_taken' using hint = 'Someone just claimed this wish.';
  end if;
  return new;
end;
$$;

create trigger gift_groups_no_double before insert on public.gift_groups
  for each row execute function public.gift_groups_no_double();

-- "Wrapped" is no longer tracked (gifts are just planned or bought).
comment on column public.claims.wrapped is 'Unused since 2026-12-06.';
