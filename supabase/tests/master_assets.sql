-- Disposable database only; apply all migrations first.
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
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000077');
insert into public.projects(id,user_id,name) values
('10000000-0000-0000-0000-000000000077','00000000-0000-0000-0000-000000000077','Mixed batch');
insert into public.photos(id,project_id,input_format,upload_quality,original_filename) values
('30000000-0000-0000-0000-000000000071','10000000-0000-0000-0000-000000000077','JPEG','OPTIMISED','Optimised.jpg'),
('30000000-0000-0000-0000-000000000072','10000000-0000-0000-0000-000000000077','JPEG','ORIGINAL','Original.jpg'),
('30000000-0000-0000-0000-000000000073','10000000-0000-0000-0000-000000000077','RAW','OPTIMISED','Camera.RAF');
select pg_temp.expect_error($q$insert into public.photos(project_id,input_format,upload_quality,original_filename)
values('10000000-0000-0000-0000-000000000077','RAW','ORIGINAL','Invalid.ARW')$q$, '23514','RAW cannot use Original quality');
select pg_temp.expect_error($q$insert into public.photos(project_id,input_format,upload_quality,original_filename)
values('10000000-0000-0000-0000-000000000077','JPEG',null,'Invalid.jpg')$q$, '23514','New photos require effective quality');
insert into public.media_assets(photo_id,asset_type,storage_path,mime_type,width,height,file_size)
select ph.id,a,ph.id::text || '/' || a::text,'image/jpeg',320,200,1000
from public.photos ph cross join unnest(array['PREVIEW','THUMBNAIL']::public.asset_type[]) a
where ph.project_id='10000000-0000-0000-0000-000000000077';
select pg_temp.check_true(not private.photo_is_ready('30000000-0000-0000-0000-000000000071'),'Browsing derivatives alone are incomplete');
insert into public.share_links(project_id,scope,token_hash) values
('10000000-0000-0000-0000-000000000077','PROJECT',encode(extensions.digest(repeat('c',64),'sha256'),'hex'));
set local role service_role;
select * from public.create_reviewer_session(repeat('c',64),'Client') \gset client_
select pg_temp.check_true((select count(*)=0 from public.get_reviewer_photos(:'client_session_token')),'Reviewer cannot list photos without downloadable files');
select pg_temp.expect_error(format('select public.set_reviewer_selection(%L,%L,%L)', :'client_session_token','30000000-0000-0000-0000-000000000071','SELECTED'),'42501','Cannot select an incomplete photo');
reset role;
select pg_temp.expect_error($q$insert into public.media_assets(photo_id,asset_type,storage_path,mime_type,width,height,file_size)
values('30000000-0000-0000-0000-000000000071','MASTER','oversized','image/jpeg',4001,2000,1000)$q$, '23514','Master long edge cannot exceed 4000px');
select pg_temp.expect_error($q$insert into public.media_assets(photo_id,asset_type,storage_path,mime_type,width,height,file_size)
values('30000000-0000-0000-0000-000000000071','MASTER','png-master','image/png',4000,2000,1000)$q$, '23514','Masters must be JPEG');
select pg_temp.expect_error($q$insert into public.media_assets(photo_id,asset_type,storage_path,mime_type,width,height,file_size)
values('30000000-0000-0000-0000-000000000071','ORIGINAL','wrong-original','image/jpeg',6000,4000,1000)$q$, '23514','Optimised JPEG cannot register ORIGINAL');
select pg_temp.expect_error($q$insert into public.media_assets(photo_id,asset_type,storage_path,mime_type,width,height,file_size)
values('30000000-0000-0000-0000-000000000072','MASTER','wrong-master','image/jpeg',4000,2000,1000)$q$, '23514','Original JPEG cannot register MASTER');
insert into public.media_assets(photo_id,asset_type,storage_path,mime_type,width,height,file_size) values
('30000000-0000-0000-0000-000000000071','MASTER','jpeg-master','image/jpeg',4000,2500,1000),
('30000000-0000-0000-0000-000000000072','ORIGINAL','original-unchanged','image/jpeg',6000,4000,999999),
('30000000-0000-0000-0000-000000000073','MASTER','raw-master','image/jpeg',3000,2000,1000);
select pg_temp.check_true((select bool_and(private.photo_is_ready(id)) from public.photos where project_id='10000000-0000-0000-0000-000000000077'),'JPEG modes and RAW are ready with their correct third asset');
select pg_temp.expect_error($q$update public.photos set upload_quality='ORIGINAL' where original_filename='Optimised.jpg'$q$, '23514','Stored MASTER prevents changing upload quality to Original');
select pg_temp.expect_error($q$update public.photos set upload_quality='OPTIMISED' where original_filename='Original.jpg'$q$, '23514','Stored ORIGINAL prevents changing upload quality to Optimised');
select pg_temp.expect_error($q$update public.media_assets set asset_type='ORIGINAL' where storage_path='jpeg-master'$q$, '23514','Cannot relabel MASTER as ORIGINAL');
select pg_temp.expect_error($q$insert into public.media_assets(photo_id,asset_type,storage_path,mime_type,width,height,file_size)
values('30000000-0000-0000-0000-000000000073','MASTER','duplicate-master','image/jpeg',3000,2000,1000)$q$, '23505','One downloadable asset per photo');
select pg_temp.expect_error($q$update public.media_assets set width=321 where asset_type='THUMBNAIL' and photo_id='30000000-0000-0000-0000-000000000073'$q$, '23514','Thumbnail limit is enforced');
set local role service_role;
select pg_temp.check_true((select count(*)=3 from public.get_reviewer_photos(:'client_session_token')),'Reviewer sees the complete mixed batch');
select public.set_reviewer_selection(:'client_session_token','30000000-0000-0000-0000-000000000073','SELECTED');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000077',true);
select pg_temp.expect_error('delete from public.media_assets','42501','Photographer cannot bypass server-verified asset handling');
rollback;
