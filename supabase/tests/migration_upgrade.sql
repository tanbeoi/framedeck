-- Disposable database ONLY. Start with the first FOUR migrations applied.
-- This test applies migration five itself, then verifies existing-data preservation.
\set ON_ERROR_STOP on
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000088');
insert into public.projects(id,user_id,name) values
('10000000-0000-0000-0000-000000000088','00000000-0000-0000-0000-000000000088','Existing project');
insert into public.folders(id,project_id,name) values
('20000000-0000-0000-0000-000000000088','10000000-0000-0000-0000-000000000088','Existing collection');
insert into public.photos(id,project_id,folder_id,original_filename) values
('30000000-0000-0000-0000-000000000088','10000000-0000-0000-0000-000000000088','20000000-0000-0000-0000-000000000088','Existing.RAF');
insert into public.media_assets(photo_id,asset_type,storage_path,mime_type,width,height,file_size)
select '30000000-0000-0000-0000-000000000088', a, 'existing/' || a::text, 'image/jpeg', 320, 200, 1000
from unnest(enum_range(null::public.asset_type)) a;
insert into public.share_links(id,project_id,scope,token_hash) values
('40000000-0000-0000-0000-000000000088','10000000-0000-0000-0000-000000000088','PROJECT',repeat('8',64));
insert into public.reviewers(id,share_link_id,name,session_token_hash,session_expires_at)
select ('50000000-0000-0000-0000-00000000000' || n)::uuid, '40000000-0000-0000-0000-000000000088', 'Existing client', repeat(n::text,64), now()+interval '1 day'
from generate_series(1,3) n;
insert into public.selections(id,reviewer_id,photo_id,status,comment,created_at,updated_at)
select ('60000000-0000-0000-0000-00000000000' || n)::uuid, ('50000000-0000-0000-0000-00000000000' || n)::uuid,
 '30000000-0000-0000-0000-000000000088', (array['REJECT','KEEP','MUST_HAVE'])[n]::public.selection_status,
 'Preserve this comment', '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z'
from generate_series(1,3) n;
\ir ../migrations/20261217000200_project_root_product_model.sql
do $$ begin
  if (select count(*) from public.selections where photo_id='30000000-0000-0000-0000-000000000088') <> 3
    or (select count(*) from public.selections where photo_id='30000000-0000-0000-0000-000000000088' and status='SELECTED') <> 2
    or (select count(*) from public.selections where photo_id='30000000-0000-0000-0000-000000000088' and status='REJECTED') <> 1 then
    raise exception 'FAIL: selection mapping lost data';
  end if;
  if (select count(*) from private.selection_status_migration_backup b join public.selections s on s.id=b.selection_id
      where s.photo_id='30000000-0000-0000-0000-000000000088' and b.legacy_status in ('REJECT','KEEP','MUST_HAVE')) <> 3 then
    raise exception 'FAIL: legacy choices were not preserved';
  end if;
  if (select count(*) from public.selections where photo_id='30000000-0000-0000-0000-000000000088'
      and comment='Preserve this comment' and created_at='2026-12-01T00:00:00Z' and updated_at='2026-12-02T00:00:00Z') <> 3 then
    raise exception 'FAIL: comments/timestamps changed';
  end if;
  if not exists (select 1 from public.photos where id='30000000-0000-0000-0000-000000000088'
      and folder_id='20000000-0000-0000-0000-000000000088' and original_filename='Existing.RAF'
      and input_format is null and not is_hidden_from_clients)
    or (select count(*) from public.media_assets where photo_id='30000000-0000-0000-0000-000000000088') <> 2 then
    raise exception 'FAIL: photo location/metadata/assets changed';
  end if;
  raise notice 'PASS: existing records, choice history, comments, timestamps, locations and assets survive upgrade';
end $$;
delete from auth.users where id='00000000-0000-0000-0000-000000000088';
