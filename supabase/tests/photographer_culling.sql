-- Run only in the disposable migrated test database.
begin;
do $$
declare
  owner_id uuid:=gen_random_uuid(); project uuid:=gen_random_uuid(); folder uuid:=gen_random_uuid();
  root_photo uuid:=gen_random_uuid(); sibling uuid:=gen_random_uuid(); child uuid:=gen_random_uuid();
  token text:=repeat('c',64); session text; root_item jsonb; batch jsonb; job jsonb;
begin
  insert into auth.users(id) values(owner_id);
  insert into public.projects(id,user_id,name) values(project,owner_id,'Cull');
  insert into public.folders(id,project_id,name) values(folder,project,'Child');
  insert into public.photos(id,project_id,folder_id,original_filename,input_format,upload_quality)
    values(root_photo,project,null,'root.jpg','JPEG','OPTIMISED'),(sibling,project,null,'other.jpg','JPEG','OPTIMISED'),(child,project,folder,'child.jpg','JPEG','OPTIMISED');
  insert into public.media_assets(photo_id,asset_type,storage_path,mime_type,width,height,file_size)
    select id,t,id::text||'/'||t::text,'image/jpeg',32,32,100 from public.photos
    cross join unnest(array['MASTER','PREVIEW','THUMBNAIL']::public.asset_type[]) t where project_id=project;
  insert into public.share_links(project_id,scope,token_hash)
    values(project,'PROJECT',encode(extensions.digest(token,'sha256'),'hex'));
  select session_token into session from public.create_reviewer_session(token,'Client');
  perform public.set_reviewer_selection(session,root_photo,'SELECTED');
  root_item:=jsonb_build_array(jsonb_build_object('id',root_photo,'status','UNREVIEWED'));
  begin
    perform public.cull_photos(gen_random_uuid(),project,null,'DELETE',root_item);
    raise exception 'foreign owner allowed';
  exception when insufficient_privilege then null; end;
  begin
    perform public.cull_photos(owner_id,project,null,'DELETE',root_item||jsonb_build_array(jsonb_build_object('id',child,'status','UNREVIEWED')));
    raise exception 'cross-folder deletion allowed';
  exception when serialization_failure then null; end;
  perform public.cull_photos(owner_id,project,null,'REJECTED',root_item);
  assert not exists(select from public.get_reviewer_photos(session) where photo_id=root_photo);
  assert exists(select from public.selections where photo_id=root_photo and status='SELECTED');
  begin
    perform public.set_reviewer_selection(session,root_photo,'REJECTED');
    raise exception 'hidden photo was editable by reviewer';
  exception when insufficient_privilege then null; end;
  root_item:=jsonb_set(root_item,'{0,status}','"REJECTED"');
  perform public.cull_photos(owner_id,project,null,'SELECTED',root_item);
  assert exists(select from public.get_reviewer_photos(session) where photo_id=root_photo);
  begin
    perform public.cull_photos(owner_id,project,null,'DELETE',root_item);
    raise exception 'stale confirmation allowed';
  exception when serialization_failure then null; end;
  batch:=jsonb_set(root_item,'{0,status}','"SELECTED"')||jsonb_build_array(jsonb_build_object('id',sibling,'status','UNREVIEWED'));
  job:=public.cull_photos(owner_id,project,null,'DELETE',batch);
  assert jsonb_array_length(job->'keys')=6;
  assert public.pending_photo_deletions() @> jsonb_build_array(job);
  assert not exists(select from public.media_assets where photo_id in(root_photo,sibling));
  assert not exists(select from public.selections where photo_id=root_photo);
  assert exists(select from public.photos where id=child);
  perform public.finish_photo_deletion((job->>'jobId')::uuid);
  assert public.pending_photo_deletions()='[]';
  assert not has_function_privilege('authenticated','public.cull_photos(uuid,uuid,uuid,text,jsonb)','execute');
  assert not has_table_privilege('authenticated','public.photos','delete');
end $$;
rollback;
