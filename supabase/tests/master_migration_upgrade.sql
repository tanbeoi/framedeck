-- Disposable database ONLY, with the first FIVE migrations already applied.
-- This test applies migration six itself. Never run against hosted user data.
\set ON_ERROR_STOP on
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000066');
insert into public.projects(id,user_id,name) values
('10000000-0000-0000-0000-000000000066','00000000-0000-0000-0000-000000000066','Before master migration');
insert into public.photos(id,project_id,input_format,original_filename) values
('30000000-0000-0000-0000-000000000061','10000000-0000-0000-0000-000000000066','JPEG','Keep-original.jpg'),
('30000000-0000-0000-0000-000000000062','10000000-0000-0000-0000-000000000066','RAW','Preview-only.RAF');
insert into public.media_assets(photo_id,asset_type,storage_path,mime_type,width,height,file_size)
select ph.id,a,ph.id::text || '/' || a::text,'image/jpeg',320,200,12345
from public.photos ph cross join unnest(array['PREVIEW','THUMBNAIL']::public.asset_type[]) a
where ph.project_id='10000000-0000-0000-0000-000000000066';
insert into public.media_assets(photo_id,asset_type,storage_path,mime_type,width,height,file_size)
values('30000000-0000-0000-0000-000000000061','ORIGINAL','preserve/exact-original.jpg','image/jpeg',6000,4000,998877);
\ir ../migrations/20261218000100_upload_quality_and_master.sql
 do $$ begin
  if not exists(select 1 from public.media_assets where photo_id='30000000-0000-0000-0000-000000000061'
    and asset_type='ORIGINAL' and storage_path='preserve/exact-original.jpg' and file_size=998877 and width=6000 and height=4000)
    or (select upload_quality is distinct from 'ORIGINAL' from public.photos where id='30000000-0000-0000-0000-000000000061') then
    raise exception 'FAIL: existing original metadata or quality changed';
  end if;
  if (select upload_quality is not null from public.photos where id='30000000-0000-0000-0000-000000000062')
    or private.photo_is_ready('30000000-0000-0000-0000-000000000062') then
    raise exception 'FAIL: preview-only historical photo was promoted to a master';
  end if;
  if not private.photo_is_ready('30000000-0000-0000-0000-000000000061') or
    (select count(*) from public.media_assets a join public.photos ph on a.photo_id=ph.id where ph.project_id='10000000-0000-0000-0000-000000000066')<>5 then
    raise exception 'FAIL: migration lost assets or original readiness';
  end if;
  raise notice 'PASS: originals and metadata preserved; preview-only history remains incomplete and unmodified';
end $$;
delete from auth.users where id='00000000-0000-0000-0000-000000000066';
