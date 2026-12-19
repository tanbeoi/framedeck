-- Disposable database only. All migrations must be applied.
\set ON_ERROR_STOP on
begin;
create function pg_temp.check_true(ok boolean,label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',label; end if; raise notice 'PASS: %',label; end $$;
create function pg_temp.expect_error(command text,expected text,label text) returns void language plpgsql as $$
begin
 begin execute command; exception when others then if sqlstate=expected then raise notice 'PASS: %',label;return;end if;raise exception 'FAIL: %, got %: %',label,sqlstate,sqlerrm;end;
 raise exception 'FAIL: %, expected error',label;
end $$;
insert into auth.users(id) values('00000000-0000-0000-0000-000000000011'),('00000000-0000-0000-0000-000000000012');
insert into public.projects(id,user_id,name) values('10000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000011','Upload test');
insert into public.folders(id,project_id,name) values('20000000-0000-0000-0000-000000000011','10000000-0000-0000-0000-000000000011','Inside');
create temp table fixture(manifest jsonb);
insert into fixture values(jsonb_build_object('projectId','10000000-0000-0000-0000-000000000011','folderId',null,'filename','Camera.ARW','inputFormat','RAW','uploadQuality','OPTIMISED','originalWidth',null,'originalHeight',null,'assets',
 (select jsonb_agg(jsonb_build_object('assetType',a,'width',320,'height',200,'byteSize',1000,'sha256',repeat('a',64))) from unnest(array['MASTER','PREVIEW','THUMBNAIL']) a)));
grant select on fixture to service_role,authenticated,anon;
set local role anon;
select pg_temp.expect_error($q$select public.start_photo_upload('00000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000011',(select manifest from fixture))$q$,'42501','Anonymous cannot reserve uploads');
set local role authenticated;
select pg_temp.expect_error('select * from private.photo_uploads','42501','Upload bookkeeping is not browser-readable');
select pg_temp.expect_error($q$select public.finish_photo_upload('00000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000011')$q$,'42501','Photographer cannot forge finalisation');
set local role service_role;
select pg_temp.expect_error($q$select public.start_photo_upload('00000000-0000-0000-0000-000000000012','30000000-0000-0000-0000-000000000011',(select manifest from fixture))$q$,'42501','Reservation rechecks project owner');
select public.start_photo_upload('00000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000011',(select manifest from fixture));
select pg_temp.check_true((select count(*)=0 from public.photos),'Reservation creates no visible photo');
select public.start_photo_upload('00000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000011',(select manifest from fixture));
select pg_temp.check_true(public.get_photo_upload('00000000-0000-0000-0000-000000000012','30000000-0000-0000-0000-000000000011') is null,'Another owner cannot retrieve reservation');
select pg_temp.expect_error($q$select public.start_photo_upload('00000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000011',(select jsonb_set(manifest,'{filename}','"different.ARW"') from fixture))$q$,'42501','An upload ID cannot be reused for different data');
select public.finish_photo_upload('00000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000011');
select public.finish_photo_upload('00000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000011');
select pg_temp.check_true((select count(*)=1 from public.photos),'Retry finalisation does not duplicate photos');
select pg_temp.check_true((select count(*)=3 from public.media_assets),'Finalisation atomically saves three assets');
select pg_temp.check_true(not public.cancel_photo_upload('00000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000011'),'Completed photo cannot be cancelled');
select public.start_photo_upload('00000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000012',(select jsonb_set(manifest,'{folderId}','"20000000-0000-0000-0000-000000000011"') from fixture));
reset role;
delete from public.folders where id='20000000-0000-0000-0000-000000000011';
set local role service_role;
select pg_temp.expect_error($q$select public.finish_photo_upload('00000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000012')$q$,'23503','Removed destination is rechecked before saving');
select pg_temp.check_true((select count(*)=1 from public.photos),'Failed finalisation leaves no partial photo');
select public.cancel_photo_upload('00000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000012');
select pg_temp.expect_error($q$select public.finish_photo_upload('00000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000012')$q$,'22023','Cancelled upload cannot be finalised');
reset role;
update private.photo_uploads set expires_at=now()-interval '1 second';
set local role service_role;
select pg_temp.check_true(jsonb_array_length(public.expired_photo_uploads())=2,'Cleanup obtains expired upload bookkeeping');
select public.mark_photo_upload_cleaned('30000000-0000-0000-0000-000000000011');
select public.mark_photo_upload_cleaned('30000000-0000-0000-0000-000000000012');
select pg_temp.check_true(jsonb_array_length(public.expired_photo_uploads())=0,'Cleaned uploads do not starve later cleanup batches');
select pg_temp.check_true((select count(*)=1 from public.photos),'Cleanup preserves completed photo records');
rollback;
