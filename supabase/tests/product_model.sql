-- Run only against a disposable database with all migrations applied.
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
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000001');
insert into public.projects(id,user_id,name) values
('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','Root');
insert into public.folders(id,project_id,name) values
('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Shared'),
('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','Outside');
insert into public.folders(id,project_id,parent_folder_id,name) values
('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','Nested');
insert into public.photos(id,project_id,folder_id,input_format,original_filename) values
('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',null,'JPEG','Root.jpg'),
('30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','RAW','Nested.ARW');
update public.photos set upload_quality='ORIGINAL' where original_filename='Root.jpg';
insert into public.media_assets(photo_id,asset_type,storage_path,mime_type,width,height,file_size)
select p.id, a, p.id::text || '/' || a::text, 'image/jpeg', 320, 200, 1000
from public.photos p cross join unnest(array['PREVIEW','THUMBNAIL']::public.asset_type[]) a;
insert into public.media_assets(photo_id,asset_type,storage_path,mime_type,width,height,file_size)
values('30000000-0000-0000-0000-000000000002','MASTER','raw/master.jpg','image/jpeg',4000,2500,1000000);
insert into public.media_assets(photo_id,asset_type,storage_path,mime_type,width,height,file_size)
values('30000000-0000-0000-0000-000000000001','ORIGINAL','root/original.jpg','image/jpeg',6000,4000,5000000);
select pg_temp.expect_error($q$insert into public.media_assets(photo_id,asset_type,storage_path,mime_type,width,height,file_size)
values('30000000-0000-0000-0000-000000000002','ORIGINAL','raw/original.jpg','image/jpeg',6000,4000,5000000)$q$,
'23514','RAW input cannot retain an ORIGINAL asset');
select pg_temp.expect_error($q$update public.photos set input_format='RAW' where original_filename='Root.jpg'$q$,
'23514','JPEG with original cannot be relabelled RAW');
select pg_temp.expect_error($q$update public.media_assets set mime_type='image/png' where asset_type='ORIGINAL'$q$,
'23514','ORIGINAL asset must be JPEG');
insert into public.share_links(id,project_id,folder_id,scope,token_hash) values
('40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',null,'PROJECT',encode(extensions.digest(repeat('a',64),'sha256'),'hex')),
('40000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','FOLDER',encode(extensions.digest(repeat('b',64),'sha256'),'hex'));
set local role service_role;
select * from public.create_reviewer_session(repeat('a',64),'Project client') \gset project_
select * from public.create_reviewer_session(repeat('b',64),'Folder client') \gset folder_
select pg_temp.check_true((select count(*)=1 from public.get_reviewer_photos(:'project_session_token')), 'Root lists immediate photo even with three assets');
select pg_temp.check_true((select selection->>'status'='UNREVIEWED' from public.get_reviewer_photos(:'project_session_token')), 'Unreviewed is the default');
select pg_temp.check_true((select count(*)=0 from public.get_reviewer_photos(:'folder_session_token')), 'Folder does not flatten descendant photos');
select pg_temp.check_true((select count(*)=1 from public.get_reviewer_folders(:'folder_session_token')), 'Folder lists immediate child navigation');
select pg_temp.check_true((select count(*)=1 from public.get_reviewer_photos(:'folder_session_token','20000000-0000-0000-0000-000000000002')), 'Folder reviewer can open descendants');
select pg_temp.expect_error(format('select * from public.get_reviewer_photos(%L,%L)', :'folder_session_token','20000000-0000-0000-0000-000000000003'), '42501','Cannot open sibling folder');
select pg_temp.expect_error(format('select * from public.get_reviewer_folders(%L,%L)', :'folder_session_token','20000000-0000-0000-0000-000000000003'), '42501','Cannot browse sibling folders');
select public.set_reviewer_selection(:'folder_session_token','30000000-0000-0000-0000-000000000002','REJECTED');
select pg_temp.check_true((select not is_hidden_from_clients from public.photos where original_filename='Nested.ARW'), 'Reviewer rejection does not hide photo globally');
select public.set_reviewer_selection(:'folder_session_token','30000000-0000-0000-0000-000000000002','SELECTED');
select public.set_reviewer_selection(:'folder_session_token','30000000-0000-0000-0000-000000000002','UNREVIEWED');
select pg_temp.check_true((select count(*)=1 from public.selections), 'Undo updates the same current selection');
reset role;
-- Photographer culling is owner-controlled and coordinated with reviewer reads.
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
update public.photos set is_hidden_from_clients=true where original_filename='Nested.ARW';
select pg_temp.check_true((select count(*)=2 from public.photos), 'Owner retains hidden photo');
set local role service_role;
select pg_temp.check_true((select count(*)=0 from public.get_reviewer_photos(:'folder_session_token','20000000-0000-0000-0000-000000000002')), 'Hidden photo excluded from reviewer asset references');
select pg_temp.expect_error(format('select public.set_reviewer_selection(%L,%L,%L)', :'folder_session_token','30000000-0000-0000-0000-000000000002','SELECTED'), '42501','Hidden photo cannot be selected');
reset role;
update public.photos set is_hidden_from_clients=false where original_filename='Nested.ARW';
set local role service_role;
select pg_temp.check_true((select count(*)=1 from public.get_reviewer_photos(:'folder_session_token','20000000-0000-0000-0000-000000000002')), 'Restoring photo restores reviewer access');
reset role;
update public.folders set parent_folder_id='20000000-0000-0000-0000-000000000003' where id='20000000-0000-0000-0000-000000000002';
set local role service_role;
select pg_temp.check_true((select count(*)=0 from public.get_reviewer_folders(:'folder_session_token')), 'Moved folder disappears from shared navigation');
select pg_temp.expect_error(format('select * from public.get_reviewer_photos(%L,%L)', :'folder_session_token','20000000-0000-0000-0000-000000000002'), '42501','Existing session cannot open moved folder');
select pg_temp.expect_error(format('select public.set_reviewer_selection(%L,%L,%L)', :'folder_session_token','30000000-0000-0000-0000-000000000002','SELECTED'), '42501','Old selection cannot bypass moved folder boundary');
set local role authenticated;
select pg_temp.expect_error($q$select * from public.get_reviewer_folders(repeat('a',64))$q$, '42501','Folder RPC is server-only');
select pg_temp.expect_error('select * from private.selection_status_migration_backup', '42501','Legacy choice backup stays private');
rollback;
