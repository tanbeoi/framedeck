\set ON_ERROR_STOP on
begin;
create function pg_temp.check_true(ok boolean, label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %', label; end if; raise notice 'PASS: %', label; end $$;
create function pg_temp.expect_error(command text, expected text, label text) returns void language plpgsql as $$
begin
  begin execute command; exception when others then
    if sqlstate = expected then raise notice 'PASS: %', label; return; end if;
    raise exception 'FAIL: %, expected %, got %: %', label, expected, sqlstate, sqlerrm;
  end;
  raise exception 'FAIL: %, expected an error', label;
end $$;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
select pg_temp.check_true((select count(*) = 2 from public.profiles), 'Auth creates profiles');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
insert into public.projects(id, user_id, name) values ('10000000-0000-0000-0000-000000000001', auth.uid(), 'Shoot A');
insert into public.folders(id, project_id, name) values
('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Shared'),
('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Outside');
insert into public.folders(id, project_id, parent_folder_id, name) values
('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Nested');
insert into public.photos(id, project_id, folder_id, original_filename) values
('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', null, 'root.ARW'),
('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'nested.RAF'),
('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', null, 'incomplete.jpg');
reset role;
update public.photos set input_format = case when original_filename = 'incomplete.jpg' then 'JPEG'::public.input_format else 'RAW'::public.input_format end;
insert into public.media_assets(photo_id, asset_type, storage_path, mime_type, width, height, file_size)
select p.id, a, p.id::text || '/' || a::text || '.jpg', 'image/jpeg', 320, 200, 1000
from public.photos p cross join unnest(array['MASTER','PREVIEW','THUMBNAIL']::public.asset_type[]) a where p.original_filename <> 'incomplete.jpg';
set local role authenticated;
insert into public.share_links(id, project_id, folder_id, scope, token_hash) values
('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'FOLDER', repeat('1',64));
select pg_temp.expect_error($q$update public.folders set parent_folder_id = '20000000-0000-0000-0000-000000000002' where id = '20000000-0000-0000-0000-000000000001'$q$, '23514', 'Cycle prevented');
select pg_temp.expect_error($q$delete from public.folders where id = '20000000-0000-0000-0000-000000000001'$q$, '23503', 'Nonempty folder deletion prevented');
select pg_temp.expect_error($q$update public.projects set user_id = '00000000-0000-0000-0000-000000000002'$q$, '23514', 'Ownership transfer prevented');
select pg_temp.expect_error($q$update public.share_links set scope = 'PROJECT', folder_id = null$q$, '23514', 'Existing share target immutable');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', true);
select pg_temp.check_true((select count(*) = 0 from public.projects), 'Other photographer cannot see projects');
select pg_temp.check_true((select count(*) = 0 from public.photos), 'Other photographer cannot see photos');
select pg_temp.check_true((select count(*) = 0 from public.media_assets), 'Other photographer cannot see assets');
select pg_temp.check_true((select count(*) = 0 from public.share_links), 'Other photographer cannot see shares');
select pg_temp.expect_error($q$insert into public.projects(user_id, name) values ('00000000-0000-0000-0000-000000000001', 'Spoof')$q$, '42501', 'Cannot spoof project owner');
insert into public.projects(id,user_id,name) values ('10000000-0000-0000-0000-000000000002',auth.uid(),'Shoot B');
select pg_temp.expect_error($q$insert into public.folders(project_id,parent_folder_id,name) values ('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','Cross project')$q$, '23503', 'Cross-project folder parent prevented');
select pg_temp.expect_error($q$insert into public.photos(project_id,folder_id,original_filename) values ('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','bad.jpg')$q$, '23503', 'Cross-project photo folder prevented');
select pg_temp.expect_error($q$insert into public.share_links(project_id,folder_id,scope,token_hash) values ('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','FOLDER',repeat('9',64))$q$, '23503', 'Cross-project folder share prevented');
reset role;
-- Raw tokens exist only in request/test memory; database rows store SHA-256.
update public.share_links set token_hash = token_hash; -- no-op permitted
-- Set the fixture hash as database owner (immutable trigger prevents rotation).
delete from public.share_links;
insert into public.share_links(id,project_id,folder_id,scope,token_hash) values
('40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','FOLDER',encode(extensions.digest(repeat('a',64),'sha256'),'hex')),
('40000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001',null,'PROJECT',encode(extensions.digest(repeat('b',64),'sha256'),'hex'));
set local role anon;
select pg_temp.expect_error('select * from public.photos', '42501', 'Anonymous direct tables denied');
select pg_temp.expect_error($q$select * from public.create_reviewer_session(repeat('a',64),'Client')$q$, '42501', 'Anonymous direct RPC denied; use Route Handler');
set local role service_role;
select * from public.create_reviewer_session(repeat('a',64),'Client One') \gset first_
select * from public.create_reviewer_session(repeat('a',64),'Client Two') \gset second_
select * from public.create_reviewer_session(repeat('b',64),'Project Client') \gset project_
select pg_temp.check_true((select count(*) = 1 from public.get_reviewer_photos(:'first_session_token', '20000000-0000-0000-0000-000000000002')), 'Opening descendant lists its immediate photo, excludes root');
select pg_temp.check_true((select count(*) = 1 from public.get_reviewer_photos(:'project_session_token')), 'Project opens root only, excludes descendants and incomplete uploads');
select public.set_reviewer_selection(:'first_session_token', '30000000-0000-0000-0000-000000000002', 'SELECTED', 'Nice');
select public.set_reviewer_selection(:'first_session_token', '30000000-0000-0000-0000-000000000002', 'SELECTED', null);
select pg_temp.check_true((select count(*) = 1 from public.selections), 'Repeated choice updates one current selection');
select pg_temp.check_true((select status = 'SELECTED' from public.selections), 'Choice updated');
select pg_temp.check_true((select selection->>'status' = 'UNREVIEWED' from public.get_reviewer_photos(:'second_session_token', '20000000-0000-0000-0000-000000000002')), 'Another session cannot read first choices');
select public.set_reviewer_selection(:'second_session_token', '30000000-0000-0000-0000-000000000002', 'REJECTED', null);
select pg_temp.check_true((select count(*) = 2 from public.selections), 'Sessions maintain independent choices');
select pg_temp.expect_error(format('select public.set_reviewer_selection(%L,%L,%L)', :'first_session_token','30000000-0000-0000-0000-000000000001','SELECTED'), '42501','Folder reviewer cannot select root photo');
select pg_temp.expect_error(format('select public.set_reviewer_selection(%L,%L,%L)', :'project_session_token','30000000-0000-0000-0000-000000000003','SELECTED'), '42501','Cannot select incomplete photo');
select pg_temp.expect_error($q$select * from public.get_reviewer_photos(repeat('f',64))$q$, '42501', 'Forged session rejected');
select pg_temp.expect_error($q$select * from public.create_reviewer_session(repeat('f',64),'Client')$q$, '42501', 'Forged share rejected');
reset role;
update public.photos set folder_id = '20000000-0000-0000-0000-000000000003' where id = '30000000-0000-0000-0000-000000000002';
set local role service_role;
select pg_temp.check_true((select count(*) = 0 from public.get_reviewer_photos(:'first_session_token')), 'Moving photo out removes reviewer access');
select pg_temp.expect_error(format('select public.set_reviewer_selection(%L,%L,%L)', :'first_session_token','30000000-0000-0000-0000-000000000002','SELECTED'), '42501','Existing selection cannot bypass moved-photo scope');
reset role;
update public.share_links set revoked_at = now() where id = '40000000-0000-0000-0000-000000000001';
set local role service_role;
select pg_temp.expect_error(format('select * from public.get_reviewer_photos(%L)', :'first_session_token'), '42501','Revocation invalidates existing session');
select pg_temp.expect_error($q$select * from public.create_reviewer_session(repeat('a',64),'Client')$q$, '42501','Revocation prevents new sessions');
reset role;
update public.reviewers set session_expires_at = now() - interval '1 second' where id = :'project_reviewer_id';
set local role service_role;
select pg_temp.expect_error(format('select * from public.get_reviewer_photos(%L)', :'project_session_token'), '42501','Expired session denied');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
select pg_temp.check_true((select count(*) = 2 from public.selections), 'Owner reads results');
select pg_temp.expect_error('select session_token_hash from public.reviewers', '42501','Session hashes not exposed to photographer');
select pg_temp.expect_error('delete from public.media_assets', '42501','Photographer cannot forge verified asset records');
select pg_temp.expect_error('delete from public.selections', '42501','Photographer cannot forge reviewer choices');
reset role;
update public.share_links set expires_at = now() - interval '1 second' where id = '40000000-0000-0000-0000-000000000002';
set local role service_role;
select pg_temp.expect_error($q$select * from public.create_reviewer_session(repeat('b',64),'Client')$q$, '42501', 'Expired link prevents new sessions');
reset role;
select pg_temp.check_true((select session_token_hash <> :'second_session_token' and char_length(session_token_hash) = 64 from public.reviewers where id = :'second_reviewer_id'), 'Only session hash is stored');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', true);
select pg_temp.check_true((select count(*) = 1 from public.profiles), 'Profiles isolated by photographer');
select pg_temp.check_true((select count(*) = 0 from public.selections), 'Other photographer cannot read results');
reset role;
-- All cascading deletes must still work despite nonempty-folder protection.
delete from public.projects where id = '10000000-0000-0000-0000-000000000001';
select pg_temp.check_true((select count(*) = 0 from public.photos), 'Project deletion cascades photos');
rollback;
