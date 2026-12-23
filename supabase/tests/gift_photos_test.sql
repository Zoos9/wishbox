-- Photo storage rules and the naming budget, on the local stand-in only (the
-- shield test covers the same helper functions on the live database).
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'mum@photo.invalid'),
  ('00000000-0000-0000-0000-0000000000b2', 'jo@photo.invalid');
insert into public.families (id, name, created_by) values
  ('00000000-0000-0000-0000-0000000000f1', 'Photo family', '00000000-0000-0000-0000-0000000000a1');
insert into public.family_members (family_id, user_id) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000b2');

do $$
declare
  mum text := '00000000-0000-0000-0000-0000000000a1';
  jo  text := '00000000-0000-0000-0000-0000000000b2';
  fam text := '00000000-0000-0000-0000-0000000000f1';
  n int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', mum)::text, true);
  set local role authenticated;
  insert into storage.objects (bucket_id, name) values ('gift-photos', fam || '/' || mum || '/a.jpg');
  begin
    insert into storage.objects (bucket_id, name) values ('gift-photos', fam || '/' || jo || '/a.jpg');
    raise exception 'PHOTO TEST FAILED: put a photo in someone else''s folder';
  exception when insufficient_privilege then null; end;
  select count(*) into n from storage.objects;
  assert n = 1, 'the person who took a photo can open it';

  perform set_config('request.jwt.claims', json_build_object('sub', jo)::text, true);
  select count(*) into n from storage.objects;
  assert n = 0, 'other family members cannot open it';
  delete from storage.objects where true;
  get diagnostics n = row_count;
  assert n = 0, 'or delete it';

  set local role service_role;
  assert public.ai_reserve(0.6, 1), 'first call fits in the limit';
  assert not public.ai_reserve(0.6, 1), 'a call that would pass the limit is refused';
  perform public.ai_refund(0.5);
  assert public.ai_reserve(0.6, 1), 'handing back the unused part makes room';
  assert not public.ai_reserve(2, 1), 'one call can never be over the limit';
  reset role;
  raise notice 'PHOTO AND BUDGET TESTS PASSED';
end $$;
rollback;
