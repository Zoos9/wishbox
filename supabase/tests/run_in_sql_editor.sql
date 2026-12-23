-- Paste this whole file into Supabase > SQL editor and press Run.
-- It creates six pretend family members, has them try to peek at claims on
-- their own lists, and then deliberately stops with an error so that NOTHING
-- is saved. Success looks like:
--   ERROR: ALL GOOD - SURPRISE SHIELD: 78 checks passed (rolled back)
-- Any other error names the check that failed.

drop schema if exists wb_test cascade;
create schema wb_test;
create table wb_test.ids (name text primary key, id uuid not null);
create table wb_test.passed (n int);
insert into wb_test.passed values (0);
grant usage on schema wb_test to authenticated, anon;
grant select on wb_test.ids to authenticated, anon;
grant select, update on wb_test.passed to authenticated, anon;

create function wb_test.id(p text) returns uuid language sql stable as
  $$ select id from wb_test.ids where name = p $$;
grant execute on function wb_test.id(text) to authenticated, anon;

create function wb_test.check(p_ok boolean, p_what text) returns void language plpgsql as $$
begin
  if p_ok is not true then
    raise exception 'SHIELD TEST FAILED: %', p_what;
  end if;
  update wb_test.passed set n = n + 1;
end $$;
grant execute on function wb_test.check(boolean, text) to authenticated, anon;

-- become someone (null = signed out)
create function wb_test.as_user(p text) returns void language plpgsql as $$
begin
  perform set_config('role', 'none', true);
  if p is null then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    perform set_config('role', 'anon', true);
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', wb_test.id(p), 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
  end if;
end $$;
grant execute on function wb_test.as_user(text) to authenticated, anon;

-- did this statement fail?
create function wb_test.fails(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  return true;
end $$;
grant execute on function wb_test.fails(text) to authenticated, anon;

create function wb_test.rows(p_sql text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute 'select count(*) from (' || p_sql || ') q' into n;
  return n;
end $$;
grant execute on function wb_test.rows(text) to authenticated, anon;

do $test$
declare
  v_family uuid;
  v_other  uuid;
  v_code   text;
  v_kid    uuid;
  v_group  uuid;
  v_n      bigint;
  v_affected bigint;
  v_photo  text;
  v_jokid  uuid;
begin
  -------------------------------------------------------------------------
  -- Cast: one family (Adam, Sarah, Jo, Mia), Leo the kid, and an outsider.
  -------------------------------------------------------------------------
  insert into auth.users (id, email, raw_user_meta_data) values
    (gen_random_uuid(), 'adam@test.invalid',  '{"display_name":"Adam"}'),
    (gen_random_uuid(), 'sarah@test.invalid', '{"display_name":"Sarah"}'),
    (gen_random_uuid(), 'jo@test.invalid',    '{"display_name":"Jo"}'),
    (gen_random_uuid(), 'mia@test.invalid',   '{"display_name":"Mia"}'),
    (gen_random_uuid(), 'leo@test.invalid',   '{"display_name":"Leo"}'),
    (gen_random_uuid(), 'out@test.invalid',   '{"display_name":"Outsider"}');
  insert into wb_test.ids
    select split_part(email, '@', 1), id from auth.users where email like '%@test.invalid';

  perform wb_test.check((select count(*) from public.profiles p join wb_test.ids t on t.id = p.id) = 6,
    'a profile is made for every new login');

  perform wb_test.as_user('adam');
  v_family := public.create_family('Test family');
  select code into v_code from public.family_invites where family_id = v_family;
  perform wb_test.check(v_code is not null, 'family creator (admin) can read the invite code');

  perform wb_test.as_user('sarah'); perform public.join_family(v_code);
  perform wb_test.as_user('jo');    perform public.join_family(v_code);
  perform wb_test.as_user('mia');   perform public.join_family(v_code);
  perform wb_test.as_user('out');   v_other := public.create_family('Other family');

  perform wb_test.as_user('mia');
  perform wb_test.check(wb_test.rows('select * from public.family_invites') = 0,
    'ordinary members cannot read the invite code');

  -- Leo: kid profile managed by Adam and Sarah
  perform wb_test.as_user('adam');
  v_kid := public.create_kid(v_family, 'Leo', '2019-05-01', null, array[wb_test.id('sarah')]);
  perform wb_test.check((select count(*) from public.kid_managers where kid_id = v_kid) = 2,
    'kid has the two managers');

  -- Wishes
  perform wb_test.as_user('mia');
  insert into public.items (family_id, owner_id, title, price, quantity) values (v_family, wb_test.id('mia'), 'Mia camera', 89.99, 2);
  insert into public.items (family_id, owner_id, title) values (v_family, wb_test.id('mia'), 'Mia slippers');
  perform wb_test.as_user('adam');
  insert into public.items (family_id, owner_id, title) values (v_family, wb_test.id('adam'), 'Adam orchid');
  insert into public.items (family_id, kid_id, title) values (v_family, v_kid, 'Leo dino set');

  -- Claims by other people
  perform wb_test.as_user('sarah');
  insert into public.claims (item_id) select id from public.items where title = 'Mia camera';
  insert into public.claims (item_id, status) select id, 'bought' from public.items where title = 'Mia slippers';
  perform wb_test.as_user('jo');
  insert into public.claims (item_id) select id from public.items where title = 'Adam orchid';
  insert into public.claims (item_id, status) select id, 'bought' from public.items where title = 'Leo dino set';
  insert into public.gift_groups (item_id, target_amount) select id, 120 from public.items where title = 'Mia camera'
    returning id into v_group;
  insert into public.gift_group_members (group_id, user_id, amount, status) values (v_group, wb_test.id('jo'), 40, 'in');
  insert into public.gift_group_members (group_id, user_id, amount, status) values (v_group, wb_test.id('sarah'), 40, 'in');

  -------------------------------------------------------------------------
  -- Givers can see each other's claims (so nobody doubles up)
  -------------------------------------------------------------------------
  perform wb_test.as_user('jo');
  perform wb_test.check(wb_test.rows($$select * from public.claims c join public.items i on i.id = c.item_id where i.title like 'Mia%'$$) = 2,
    'Jo sees Sarah''s claims on Mia''s list');
  perform wb_test.as_user('adam');
  perform wb_test.check(wb_test.rows($$select * from public.claims c join public.items i on i.id = c.item_id where i.title like 'Mia%'$$) = 2,
    'Adam sees claims on Mia''s list');
  perform wb_test.check(wb_test.rows('select * from public.gift_group_members') = 2,
    'Adam sees the group gift members for Mia''s camera');
  -- No double-ups: a fully taken wish can't be claimed again
  perform wb_test.check(wb_test.fails($$insert into public.claims (item_id) select id from public.items where title = 'Mia camera'$$),
    'Adam cannot claim Mia''s camera once both are taken');
  perform wb_test.as_user('sarah');
  perform wb_test.check(wb_test.fails($$insert into public.gift_groups (item_id) select id from public.items where title = 'Leo dino set'$$),
    'Sarah cannot start a group gift on a wish Jo already bought');

  -------------------------------------------------------------------------
  -- PEEK ATTEMPTS: all must come back empty or fail
  -------------------------------------------------------------------------
  perform wb_test.as_user('mia');
  perform wb_test.check(wb_test.rows('select * from public.claims') = 2,
    'PEEK: Mia selects every claim and gets only the 2 on other lists, none of the 3 on hers');
  perform wb_test.check(wb_test.rows($$select * from public.claims c join public.items i on i.id = c.item_id where i.owner_id = auth.uid()$$) = 0,
    'PEEK: Mia joins claims to her own wishes and gets nothing');
  perform wb_test.check(wb_test.rows('select * from public.gift_groups') = 0,
    'PEEK: Mia cannot see the group gift for her camera');
  perform wb_test.check(wb_test.rows('select * from public.gift_group_members') = 0,
    'PEEK: Mia cannot see who chipped in');
  perform wb_test.check(not public.can_see_claims((select id from public.items where title = 'Mia camera')),
    'PEEK: the shield function says no to Mia');
  perform wb_test.check(wb_test.fails($$insert into public.claims (item_id) select id from public.items where title = 'Mia camera'$$),
    'PEEK: Mia cannot claim her own wish to probe it');
  perform wb_test.check(wb_test.fails($$insert into public.gift_groups (item_id) select id from public.items where title = 'Mia slippers'$$),
    'PEEK: Mia cannot start a group gift on her own wish');
  update public.claims set status = 'planned' where true;
  get diagnostics v_affected = row_count;
  perform wb_test.check(v_affected = 0, 'PEEK: Mia cannot touch claims with a blind update');
  delete from public.claims where true;
  get diagnostics v_affected = row_count;
  perform wb_test.check(v_affected = 0, 'PEEK: Mia cannot delete claims with a blind delete');
  delete from public.gift_group_members where true;
  get diagnostics v_affected = row_count;
  perform wb_test.check(v_affected = 0, 'PEEK: Mia cannot delete group members blind');
  perform wb_test.check(wb_test.fails($$update public.items set owner_id = wb_test.id('jo') where title = 'Mia camera'$$),
    'PEEK: Mia cannot move her wish onto another list to see its claims');
  perform wb_test.check(wb_test.rows($$select * from public.items where title like 'Mia%' and deleted_at is null$$) = 2,
    'Mia still sees her own wishes');

  perform wb_test.as_user('adam');
  perform wb_test.check(wb_test.rows($$select * from public.claims c join public.items i on i.id = c.item_id where i.owner_id = auth.uid()$$) = 0,
    'PEEK: Adam sees no claims on his own list');
  perform wb_test.check(wb_test.fails(format($$insert into public.gift_group_members (group_id, user_id) values (%L, %L)$$, v_group, wb_test.id('mia'))),
    'PEEK: nobody can add Mia to her own group gift');

  perform wb_test.as_user('jo');
  perform wb_test.check(wb_test.fails(format($$insert into public.gift_group_members (group_id, user_id) values (%L, %L)$$, v_group, wb_test.id('mia'))),
    'PEEK: the organizer cannot invite Mia to her own group gift');
  perform wb_test.check(wb_test.fails(format($$insert into public.claims (item_id, user_id) select id, %L from public.items where title = 'Adam orchid'$$, wb_test.id('sarah'))),
    'Jo cannot claim in Sarah''s name');

  -------------------------------------------------------------------------
  -- Outsiders and signed-out visitors see nothing
  -------------------------------------------------------------------------
  perform wb_test.as_user('out');
  perform wb_test.check(wb_test.rows('select * from public.items') = 0, 'outsider sees no wishes');
  perform wb_test.check(wb_test.rows('select * from public.claims') = 0, 'outsider sees no claims');
  perform wb_test.check(wb_test.rows($$select * from public.families where name = 'Test family'$$) = 0, 'outsider sees no family');
  perform wb_test.check(wb_test.rows($$select * from public.profiles where display_name in ('Adam','Mia','Jo','Sarah')$$) = 0, 'outsider sees no profiles');
  perform wb_test.check(wb_test.rows('select * from public.kids') = 0, 'outsider sees no kids');
  perform wb_test.check(wb_test.fails($$insert into public.claims (item_id) select id from public.items limit 1$$)
                        or wb_test.rows('select * from public.claims') = 0, 'outsider cannot claim');
  perform wb_test.check(wb_test.fails('select public.join_family(''not-a-real-code'')'), 'a made-up invite code is refused');

  perform wb_test.as_user(null);
  perform wb_test.check(wb_test.fails('select * from public.items'), 'signed-out visitor cannot read wishes');
  perform wb_test.check(wb_test.fails('select * from public.claims'), 'signed-out visitor cannot read claims');
  perform wb_test.check(wb_test.rows(format('select * from public.invite_preview(%L)', v_code)) = 1,
    'signed-out visitor can see the family name for a real invite link');

  -------------------------------------------------------------------------
  -- Editing other people's lists
  -------------------------------------------------------------------------
  perform wb_test.as_user('sarah');
  perform wb_test.check(wb_test.fails(format($$insert into public.items (family_id, owner_id, title) values (%L, %L, 'sneaky')$$, v_family, wb_test.id('mia'))),
    'Sarah cannot add a wish to Mia''s list');
  update public.items set title = 'changed' where title = 'Mia camera';
  get diagnostics v_affected = row_count;
  perform wb_test.check(v_affected = 0, 'Sarah cannot edit Mia''s wish');
  perform wb_test.as_user('jo');
  perform wb_test.check(wb_test.fails(format($$insert into public.items (family_id, kid_id, title) values (%L, %L, 'from jo')$$, v_family, v_kid)),
    'Jo (not a manager) cannot add to Leo''s list');

  -------------------------------------------------------------------------
  -- Kids: managers see claims (by design) until the kid gets a login
  -------------------------------------------------------------------------
  perform wb_test.as_user('adam');
  perform wb_test.check(wb_test.rows($$select * from public.claims c join public.items i on i.id = c.item_id where i.kid_id is not null$$) = 1,
    'Adam (manager) sees Jo''s claim on Leo''s list');
  update public.kids set linked_user_id = wb_test.id('leo') where id = v_kid;
  perform wb_test.as_user('adam');
  perform wb_test.check(wb_test.rows($$select * from public.claims c join public.items i on i.id = c.item_id where i.kid_id is not null$$) = 1,
    'Adam still sees claims on Leo''s list after Leo gets a login');
  perform set_config('role', 'none', true);
  insert into public.family_members (family_id, user_id) values (v_family, wb_test.id('leo'));
  perform wb_test.as_user('leo');
  perform wb_test.check(wb_test.rows($$select * from public.items where kid_id is not null$$) = 1,
    'Leo sees his own wishes once he has a login');
  perform wb_test.check(wb_test.rows('select * from public.claims c join public.items i on i.id = c.item_id where i.kid_id is not null') = 0,
    'PEEK: Leo cannot see claims on his own list once he has a login');

  -------------------------------------------------------------------------
  -- Removing a wish keeps the giver informed
  -------------------------------------------------------------------------
  perform wb_test.as_user('mia');
  update public.items set deleted_at = now() where title = 'Mia slippers';
  perform wb_test.check(wb_test.fails($$delete from public.items where title = 'Mia camera'$$)
                        or wb_test.rows($$select * from public.items where title = 'Mia camera'$$) = 1,
    'wishes are never hard-deleted');
  perform wb_test.as_user('sarah');
  perform wb_test.check(wb_test.rows($$select * from public.claims c join public.items i on i.id = c.item_id where i.title = 'Mia slippers' and i.deleted_at is not null$$) = 1,
    'Sarah still sees her bought claim after Mia removes the wish');
  perform wb_test.as_user('jo');
  perform wb_test.check(wb_test.fails($$insert into public.claims (item_id) select id from public.items where title = 'Mia slippers'$$),
    'nobody can claim a removed wish');

  -------------------------------------------------------------------------
  -- Linked Amazon lists: only the list's own editors see or change them
  -------------------------------------------------------------------------
  perform wb_test.as_user('mia');
  insert into public.linked_lists (family_id, owner_id, url, name)
    values (v_family, wb_test.id('mia'), 'https://www.amazon.com/hz/wishlist/ls/TESTMIA1', 'Mia list');
  perform wb_test.check(wb_test.rows('select * from public.linked_lists') = 1, 'Mia sees her own linked Amazon list');
  perform wb_test.as_user('sarah');
  perform wb_test.check(wb_test.rows('select * from public.linked_lists') = 0, 'Sarah cannot see Mia''s linked list');
  update public.linked_lists set url = 'https://evil.invalid/x';
  get diagnostics v_affected = row_count;
  perform wb_test.check(v_affected = 0, 'Sarah cannot change Mia''s linked list');
  perform wb_test.check(wb_test.fails($$insert into public.linked_lists (family_id, owner_id, url) values ($$ || quote_literal(v_family) || $$, $$ || quote_literal(wb_test.id('mia')) || $$, 'https://www.amazon.com/hz/wishlist/ls/X1')$$),
    'Sarah cannot link a list to Mia''s wishes');
  perform wb_test.check(not wb_test.fails($$insert into public.linked_lists (family_id, kid_id, url) values ($$ || quote_literal(v_family) || $$, $$ || quote_literal(v_kid) || $$, 'https://www.amazon.com/hz/wishlist/ls/TESTLEO1')$$),
    'Sarah (Leo''s manager) can link an Amazon list to Leo''s wishes');
  perform wb_test.as_user('jo');
  perform wb_test.check(wb_test.rows('select * from public.linked_lists') = 0, 'Jo (not a manager) sees no linked lists');
  delete from public.linked_lists;
  get diagnostics v_affected = row_count;
  perform wb_test.check(v_affected = 0, 'Jo cannot remove anyone''s linked list');
  perform wb_test.as_user('out');
  perform wb_test.check(wb_test.fails($$insert into public.linked_lists (family_id, owner_id, url) values ($$ || quote_literal(v_family) || $$, auth.uid(), 'https://www.amazon.com/hz/wishlist/ls/X2')$$),
    'an outsider cannot add a linked list to the family');
  perform wb_test.as_user('mia');
  delete from public.linked_lists;
  perform wb_test.check(wb_test.rows('select * from public.linked_lists') = 0,
    'Mia can stop checking her Amazon list');

  -------------------------------------------------------------------------
  -- Gifts not on a list: the person they're for can never see them
  -------------------------------------------------------------------------
  perform wb_test.as_user('sarah');
  insert into public.off_list_gifts (family_id, owner_id, title, note)
    values (v_family, wb_test.id('mia'), 'Mia scarf', 'from the market');
  perform wb_test.check(wb_test.rows('select * from public.off_list_gifts') = 1,
    'Sarah sees the scarf she got Mia');
  perform wb_test.as_user('jo');
  perform wb_test.check(wb_test.rows($$select * from public.off_list_gifts where title = 'Mia scarf'$$) = 1,
    'Jo sees Sarah''s off-list gift for Mia (so nobody doubles up)');
  update public.off_list_gifts set title = 'changed' where title = 'Mia scarf';
  get diagnostics v_affected = row_count;
  perform wb_test.check(v_affected = 0, 'Jo cannot change Sarah''s off-list gift');
  delete from public.off_list_gifts where title = 'Mia scarf';
  get diagnostics v_affected = row_count;
  perform wb_test.check(v_affected = 0, 'Jo cannot delete Sarah''s off-list gift');
  perform wb_test.check(wb_test.fails(format($$insert into public.off_list_gifts (family_id, owner_id, giver_id, title) values (%L, %L, %L, 'in sarah''s name')$$, v_family, wb_test.id('mia'), wb_test.id('sarah'))),
    'Jo cannot log a gift in Sarah''s name');

  perform wb_test.as_user('mia');
  perform wb_test.check(wb_test.rows('select * from public.off_list_gifts') = 0,
    'PEEK: Mia cannot see the off-list gift Sarah got her');
  perform wb_test.check(wb_test.rows($$select * from public.off_list_gifts where owner_id = auth.uid()$$) = 0,
    'PEEK: Mia asks for gifts for herself and gets nothing');
  perform wb_test.check(not public.can_see_gifts_for(v_family, wb_test.id('mia'), null),
    'PEEK: the gift shield function says no to Mia');
  perform wb_test.check(wb_test.fails(format($$insert into public.off_list_gifts (family_id, owner_id, title) values (%L, %L, 'probe')$$, v_family, wb_test.id('mia'))),
    'PEEK: Mia cannot log a gift for herself to probe');
  update public.off_list_gifts set status = 'planned' where true;
  get diagnostics v_affected = row_count;
  perform wb_test.check(v_affected = 0, 'PEEK: Mia cannot touch off-list gifts with a blind update');
  delete from public.off_list_gifts where true;
  get diagnostics v_affected = row_count;
  perform wb_test.check(v_affected = 0, 'PEEK: Mia cannot delete off-list gifts blind');

  perform wb_test.as_user('sarah');
  perform wb_test.check(wb_test.fails(format($$update public.off_list_gifts set owner_id = %L where title = 'Mia scarf'$$, wb_test.id('jo'))),
    'Sarah cannot move the scarf onto someone else');
  perform wb_test.check(wb_test.fails(format($$update public.off_list_gifts set owner_id = %L where title = 'Mia scarf'$$, wb_test.id('sarah'))),
    'PEEK: Sarah cannot move a gift onto herself');
  update public.off_list_gifts set status = 'planned', title = 'Mia red scarf' where title = 'Mia scarf';
  get diagnostics v_affected = row_count;
  perform wb_test.check(v_affected = 1, 'Sarah can edit her own off-list gift');

  -- Leo has a login now: his managers still see gifts for him, Leo never does
  perform wb_test.as_user('jo');
  insert into public.off_list_gifts (family_id, kid_id, title, occasion)
    values (v_family, v_kid, 'Leo kite', 'birthday');
  perform wb_test.as_user('adam');
  perform wb_test.check(wb_test.rows('select * from public.off_list_gifts where kid_id is not null') = 1,
    'Adam (Leo''s manager) sees Jo''s off-list gift for Leo');
  perform wb_test.as_user('leo');
  perform wb_test.check(wb_test.rows('select * from public.off_list_gifts where kid_id is not null') = 0,
    'PEEK: Leo cannot see off-list gifts for him');
  perform wb_test.check(wb_test.fails(format($$insert into public.off_list_gifts (family_id, kid_id, title) values (%L, %L, 'probe')$$, v_family, v_kid)),
    'PEEK: Leo cannot log a gift for himself');

  perform wb_test.as_user('out');
  perform wb_test.check(wb_test.rows('select * from public.off_list_gifts') = 0, 'outsider sees no off-list gifts');
  perform wb_test.check(wb_test.fails(format($$insert into public.off_list_gifts (family_id, owner_id, title) values (%L, %L, 'x')$$, v_family, wb_test.id('mia'))),
    'an outsider cannot log a gift for someone in the family');
  perform wb_test.as_user('jo');
  perform wb_test.check(wb_test.fails(format($$insert into public.off_list_gifts (family_id, owner_id, title) values (%L, %L, 'x')$$, v_family, wb_test.id('out'))),
    'Jo cannot log a gift for someone outside the family');
  perform wb_test.as_user(null);
  perform wb_test.check(wb_test.fails('select * from public.off_list_gifts'), 'signed-out visitor cannot read off-list gifts');

  -------------------------------------------------------------------------
  -- Thank-you list: only the kid's managers, photos included
  -------------------------------------------------------------------------
  perform wb_test.as_user('adam');
  v_photo := v_family || '/' || wb_test.id('adam') || '/truck.jpg';
  insert into public.received_gifts (family_id, kid_id, from_name, photo_path)
    values (v_family, v_kid, 'Mrs Lee next door', v_photo);
  perform wb_test.check(wb_test.fails(format($$insert into public.received_gifts (family_id, kid_id, from_name) values (%L, %L, 'Jo')$$, v_family, v_kid)),
    'a received gift needs a name or a photo');
  perform wb_test.check(public.can_see_gift_photo(v_photo), 'Adam can open the photo he took');

  perform wb_test.as_user('sarah');
  perform wb_test.check(wb_test.rows('select * from public.received_gifts') = 1, 'Sarah (also Leo''s manager) sees the gift');
  perform wb_test.check(public.can_see_gift_photo(v_photo), 'Sarah can open its photo');
  update public.received_gifts set thanked_at = now(), title = 'Toy truck' where kid_id = v_kid;
  get diagnostics v_affected = row_count;
  perform wb_test.check(v_affected = 1, 'Sarah can name it and tick off the thank-you');

  perform wb_test.as_user('jo');
  perform wb_test.check(wb_test.rows('select * from public.received_gifts') = 0, 'Jo (not a manager) sees no received gifts');
  perform wb_test.check(not public.can_see_gift_photo(v_photo), 'Jo cannot open the photo');
  perform wb_test.check(wb_test.fails(format($$insert into public.received_gifts (family_id, kid_id, title) values (%L, %L, 'x')$$, v_family, v_kid)),
    'Jo cannot log a gift for a kid she does not manage');
  v_jokid := public.create_kid(v_family, 'Pip', null, null, null);
  perform wb_test.check(wb_test.fails(format($$insert into public.received_gifts (family_id, kid_id, photo_path) values (%L, %L, %L)$$, v_family, v_jokid, v_photo)),
    'Jo cannot point her own gift at Adam''s photo to open it');
  insert into public.received_gifts (family_id, kid_id, title) values (v_family, v_jokid, 'Pip drum');
  perform wb_test.check(wb_test.fails(format($$update public.received_gifts set photo_path = %L where title = 'Pip drum'$$, v_photo)),
    'nor by editing the gift afterwards');
  perform wb_test.check(wb_test.fails(format($$update public.received_gifts set kid_id = %L where title = 'Pip drum'$$, v_kid)),
    'Jo cannot move a gift onto a kid she does not manage');

  perform wb_test.as_user('leo');
  perform wb_test.check(wb_test.rows('select * from public.received_gifts') = 0, 'Leo''s own login does not see the thank-you list');
  perform wb_test.as_user('out');
  perform wb_test.check(wb_test.rows('select * from public.received_gifts') = 0, 'outsider sees no received gifts');
  perform wb_test.check(not public.can_see_gift_photo(v_photo), 'outsider cannot open the photo');
  perform wb_test.check(wb_test.fails('select * from public.ai_spend'), 'nobody can read the naming budget');
  perform wb_test.check(wb_test.fails('select public.ai_reserve(0.001, 1)'), 'nobody can use up the naming budget directly');
  perform wb_test.check(wb_test.fails('select public.ai_refund(1)'), 'nobody can reset the naming budget');
  perform wb_test.as_user(null);
  perform wb_test.check(wb_test.fails('select * from public.received_gifts'), 'signed-out visitor cannot read received gifts');

  -- Anyone can keep a list of what they were given themselves
  perform wb_test.as_user('mia');
  v_photo := v_family || '/' || wb_test.id('mia') || '/scarf.jpg';
  insert into public.received_gifts (family_id, owner_id, from_name, photo_path) values (v_family, wb_test.id('mia'), 'Sarah', v_photo);
  perform wb_test.check(wb_test.rows('select * from public.received_gifts') = 1, 'Mia sees her own received gift');
  perform wb_test.check(wb_test.fails(format($$insert into public.received_gifts (family_id, owner_id, title) values (%L, %L, 'x')$$, v_family, wb_test.id('jo'))),
    'Mia cannot log a gift as if Jo got it');
  perform wb_test.check(wb_test.fails(format($$insert into public.received_gifts (family_id, title) values (%L, 'x')$$, v_family)),
    'a received gift needs someone who got it');
  perform wb_test.check(wb_test.fails(format($$update public.received_gifts set owner_id = %L$$, wb_test.id('jo'))),
    'Mia cannot hand her gift to Jo''s list');
  perform wb_test.check(wb_test.fails(format($$update public.received_gifts set owner_id = null, kid_id = %L$$, v_kid)),
    'Mia cannot move it onto a kid she does not manage');
  perform wb_test.as_user('sarah');
  perform wb_test.check(wb_test.rows('select * from public.received_gifts where owner_id is not null') = 0,
    'Sarah cannot see what Mia logged, even though she gave it');
  perform wb_test.check(not public.can_see_gift_photo(v_photo), 'or open its photo');
  perform wb_test.as_user('out');
  perform wb_test.check(wb_test.fails(format($$insert into public.received_gifts (family_id, owner_id, title) values (%L, %L, 'x')$$, v_family, wb_test.id('out'))),
    'outsider cannot log into this family');

  -------------------------------------------------------------------------
  -- Logins: usernames can't be hijacked, PINs never readable
  -------------------------------------------------------------------------
  perform set_config('role', 'none', true);
  update public.profiles set username = 'mia_test' where id = wb_test.id('mia');
  perform wb_test.as_user('mia');
  perform wb_test.check(wb_test.fails($$update public.profiles set username = 'someone_else' where id = auth.uid()$$),
    'Mia cannot change her username (it is her login)');
  perform wb_test.check(wb_test.fails('select encrypted_password from auth.users'),
    'nobody can read login PINs');
  perform wb_test.as_user('sarah');
  update public.profiles set display_name = 'Hacked' where id = wb_test.id('mia');
  get diagnostics v_affected = row_count;
  perform wb_test.check(v_affected = 0, 'Sarah cannot rename Mia');

  perform set_config('role', 'none', true);
  select n into v_n from wb_test.passed;
  raise exception 'ALL GOOD - SURPRISE SHIELD: % checks passed (rolled back)', v_n;
end
$test$;

