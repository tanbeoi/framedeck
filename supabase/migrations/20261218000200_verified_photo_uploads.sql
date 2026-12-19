begin;
-- Upload bookkeeping is private. A saved Photo is created only at finalisation.
create table private.photo_uploads (
  id uuid primary key,
  -- Keep cleanup details even if a project/account disappears during an upload.
  -- Ownership and live project membership are checked by every relevant RPC.
  owner_id uuid not null,
  project_id uuid not null,
  manifest jsonb not null,
  status text not null default 'pending' check (status in ('pending','ready','cancelled')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '1 hour'),
  cleaned_at timestamptz
);
alter table private.photo_uploads enable row level security;
revoke all on private.photo_uploads from public, anon, authenticated, service_role;
create index photo_uploads_expiry_idx on private.photo_uploads(expires_at) where status <> 'ready';

create function public.start_photo_upload(p_owner_id uuid, p_upload_id uuid, p_manifest jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare project uuid; folder uuid; item private.photo_uploads; a jsonb; quality public.upload_quality; format public.input_format;
begin
  project := (p_manifest->>'projectId')::uuid;
  folder := (p_manifest->>'folderId')::uuid;
  quality := (p_manifest->>'uploadQuality')::public.upload_quality;
  format := (p_manifest->>'inputFormat')::public.input_format;
  perform 1 from public.projects where id=project and user_id=p_owner_id for update;
  if not found then raise exception 'Project not found' using errcode='42501'; end if;
  if folder is not null and not exists(select 1 from public.folders where id=folder and project_id=project) then
    raise exception 'Folder not found in this project' using errcode='23503';
  end if;
  if quality is null or format is null or (quality='ORIGINAL' and format<>'JPEG')
    or char_length(btrim(coalesce(p_manifest->>'filename',''))) not between 1 and 1024
    or jsonb_typeof(p_manifest->'assets') is distinct from 'array'
    or jsonb_array_length(p_manifest->'assets')<>3 then
    raise exception 'Invalid photo manifest' using errcode='22023';
  end if;
  if (select count(distinct x->>'assetType') from jsonb_array_elements(p_manifest->'assets') x)<>3
    or not (p_manifest->'assets' @> '[{"assetType":"PREVIEW"},{"assetType":"THUMBNAIL"}]'::jsonb)
    or not (p_manifest->'assets' @> jsonb_build_array(jsonb_build_object('assetType',case when quality='ORIGINAL' then 'ORIGINAL' else 'MASTER' end))) then
    raise exception 'Require two derivatives and the matching download asset' using errcode='22023';
  end if;
  for a in select * from jsonb_array_elements(p_manifest->'assets') loop
    if coalesce((a->>'width')::bigint,0)<=0 or coalesce((a->>'height')::bigint,0)<=0
      or (a->>'width')::bigint*(a->>'height')::bigint>50000000
      or coalesce((a->>'byteSize')::bigint,0) not between 1 and 41943040
      or coalesce(a->>'sha256','') !~ '^[0-9a-f]{64}$'
      or ((a->>'assetType')<>'ORIGINAL' and greatest((a->>'width')::int,(a->>'height')::int)>
        case a->>'assetType' when 'MASTER' then 4000 when 'PREVIEW' then 1920 else 320 end) then
      raise exception 'Invalid photo asset' using errcode='22023';
    end if;
  end loop;
  insert into private.photo_uploads(id,owner_id,project_id,manifest) values(p_upload_id,p_owner_id,project,p_manifest)
    on conflict(id) do nothing;
  select * into item from private.photo_uploads where id=p_upload_id for update;
  if item.owner_id<>p_owner_id or item.manifest<>p_manifest then
    raise exception 'Upload does not match its reservation' using errcode='42501';
  end if;
  if item.status='cancelled' or (item.status='pending' and item.expires_at<=now()) then
    raise exception 'Upload expired or cancelled; choose the photo again' using errcode='22023';
  end if;
  return to_jsonb(item);
end;
$$;
create function public.get_photo_upload(p_owner_id uuid,p_upload_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(u) from private.photo_uploads u join public.projects p on p.id=u.project_id
  where u.id=p_upload_id and u.owner_id=p_owner_id and p.user_id=p_owner_id;
$$;
create function public.finish_photo_upload(p_owner_id uuid,p_upload_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare item private.photo_uploads; m jsonb; a jsonb; folder uuid; project uuid; next_position integer;
begin
  select u.project_id into project from private.photo_uploads u where u.id=p_upload_id and u.owner_id=p_owner_id;
  perform 1 from public.projects where id=project and user_id=p_owner_id for update;
  if not found then raise exception 'Project not found' using errcode='42501'; end if;
  select * into item from private.photo_uploads where id=p_upload_id and owner_id=p_owner_id for update;
  if item.status='ready' and exists(select 1 from public.photos where id=item.id) then return item.id; end if;
  if item.status<>'pending' or item.expires_at<=now() then
    raise exception 'Upload expired, cancelled or removed' using errcode='22023';
  end if;
  m:=item.manifest; folder:=(m->>'folderId')::uuid;
  if folder is not null and not exists(select 1 from public.folders where id=folder and project_id=project) then
    raise exception 'Destination folder no longer exists' using errcode='23503';
  end if;
  select coalesce(max(position)+1,0) into next_position from public.photos
    where project_id=project and folder_id is not distinct from folder;
  insert into public.photos(id,project_id,folder_id,original_filename,input_format,upload_quality,original_width,original_height,position)
  values(item.id,project,folder,m->>'filename',(m->>'inputFormat')::public.input_format,(m->>'uploadQuality')::public.upload_quality,
    (m->>'originalWidth')::integer,(m->>'originalHeight')::integer,next_position);
  for a in select * from jsonb_array_elements(m->'assets') loop
    insert into public.media_assets(photo_id,asset_type,storage_path,mime_type,width,height,file_size)
    values(item.id,(a->>'assetType')::public.asset_type,
      'photos/'||p_owner_id::text||'/'||project::text||'/'||item.id::text||'/'||lower(a->>'assetType')||'.jpg',
      'image/jpeg',(a->>'width')::int,(a->>'height')::int,(a->>'byteSize')::bigint);
  end loop;
  if not private.photo_is_ready(item.id) then raise exception 'Photo assets are incomplete' using errcode='23514'; end if;
  update private.photo_uploads set status='ready' where id=item.id;
  return item.id;
end;
$$;
create function public.cancel_photo_upload(p_owner_id uuid,p_upload_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare item private.photo_uploads;
begin
  select * into item from private.photo_uploads where id=p_upload_id and owner_id=p_owner_id for update;
  if not found then raise exception 'Upload not found' using errcode='P0002'; end if;
  if item.status='ready' then return false; end if;
  update private.photo_uploads set status='cancelled',cleaned_at=null where id=item.id;
  return true;
end;
$$;
-- Administrative housekeeping: cancel expired unfinished uploads before deleting
-- their objects; completed uploads expose only staging keys to cleanup.
create function public.expired_photo_uploads()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  delete from private.photo_uploads where status='cancelled' and cleaned_at<now()-interval '1 day';
  with candidates as (
    select u.id from private.photo_uploads u where expires_at<=now() and
      (cleaned_at is null or (status='ready' and not exists(select 1 from public.photos ph where ph.id=u.id)))
      order by expires_at limit 50 for update skip locked
  ), claimed as (
    update private.photo_uploads set status=case when status='ready' and exists(select 1 from public.photos ph where ph.id=private.photo_uploads.id) then 'ready' else 'cancelled' end
      where id in(select id from candidates) returning *
  ) select coalesce(jsonb_agg(to_jsonb(claimed)),'[]'::jsonb) into result from claimed;
  return result;
end;
$$;
create function public.mark_photo_upload_cleaned(p_upload_id uuid)
returns void language sql security definer set search_path = '' as $$
  update private.photo_uploads set cleaned_at=now() where id=p_upload_id and expires_at<=now() and status in ('ready','cancelled');
$$;
revoke all on function public.start_photo_upload(uuid,uuid,jsonb) from public,anon,authenticated;
revoke all on function public.get_photo_upload(uuid,uuid) from public,anon,authenticated;
revoke all on function public.finish_photo_upload(uuid,uuid) from public,anon,authenticated;
revoke all on function public.cancel_photo_upload(uuid,uuid) from public,anon,authenticated;
revoke all on function public.expired_photo_uploads() from public,anon,authenticated;
revoke all on function public.mark_photo_upload_cleaned(uuid) from public,anon,authenticated;
grant execute on function public.start_photo_upload(uuid,uuid,jsonb) to service_role;
grant execute on function public.get_photo_upload(uuid,uuid) to service_role;
grant execute on function public.finish_photo_upload(uuid,uuid) to service_role;
grant execute on function public.cancel_photo_upload(uuid,uuid) to service_role;
grant execute on function public.expired_photo_uploads() to service_role;
grant execute on function public.mark_photo_upload_cleaned(uuid) to service_role;
commit;
