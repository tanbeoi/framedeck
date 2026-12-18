begin;
-- Existing original bytes, object keys, photo IDs and reviewer choices are untouched.
-- Original quality is a photographer upload decision, never a client download option.
create type public.upload_quality as enum ('OPTIMISED', 'ORIGINAL');
alter table public.photos add column upload_quality public.upload_quality;
-- A retained ORIGINAL is the only reliable evidence of a historical upload choice.
-- Preview-only records remain unknown/incomplete; never promote a preview to MASTER.
update public.photos ph set upload_quality = 'ORIGINAL'
where ph.input_format = 'JPEG' and exists (
  select 1 from public.media_assets a where a.photo_id = ph.id and a.asset_type = 'ORIGINAL'
);
alter table public.photos alter column upload_quality set default 'OPTIMISED';

alter type public.asset_type rename to asset_type_previous;
create type public.asset_type as enum ('MASTER', 'PREVIEW', 'THUMBNAIL', 'ORIGINAL');
alter table public.media_assets alter column asset_type type public.asset_type
using asset_type::text::public.asset_type;
drop type public.asset_type_previous;
-- An incomplete upload may have no download asset yet, but can never have both.
-- The partial unique index also protects simultaneous MASTER/ORIGINAL insertions.
create unique index media_assets_one_download_idx on public.media_assets(photo_id)
where asset_type in ('MASTER','ORIGINAL');
alter table public.media_assets add constraint media_assets_master_jpeg
check (asset_type <> 'MASTER' or (mime_type = 'image/jpeg' and greatest(width,height) <= 4000)) not valid;
alter table public.media_assets add constraint media_assets_derivative_dimensions
check ((asset_type <> 'PREVIEW' or greatest(width,height) <= 1920)
   and (asset_type <> 'THUMBNAIL' or greatest(width,height) <= 320)) not valid;

create function private.guard_upload_quality() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if TG_OP = 'INSERT' and new.upload_quality is null then
    raise exception 'New photos require an effective upload quality' using errcode = '23514';
  end if;
  if new.upload_quality = 'ORIGINAL' and new.input_format is distinct from 'JPEG'::public.input_format then
    raise exception 'Original upload quality is available only for JPEG inputs' using errcode = '23514';
  end if;
  if exists (select 1 from public.media_assets a where a.photo_id = new.id and (
    (a.asset_type = 'ORIGINAL' and (new.upload_quality is distinct from 'ORIGINAL'::public.upload_quality or new.input_format is distinct from 'JPEG'::public.input_format))
    or (a.asset_type = 'MASTER' and (new.upload_quality is distinct from 'OPTIMISED'::public.upload_quality or new.input_format is null))
  )) then raise exception 'Effective quality must match the retained downloadable asset' using errcode = '23514'; end if;
  return new;
end;
$$;
create trigger photos_upload_quality before insert or update on public.photos
for each row execute function private.guard_upload_quality();

create function private.guard_download_asset() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ph public.photos;
begin
  -- Serialise asset validation with photo quality changes and competing inserts.
  select * into ph from public.photos where id = new.photo_id for update;
  if new.asset_type = 'MASTER' and
     (ph.upload_quality is distinct from 'OPTIMISED'::public.upload_quality or ph.input_format is null) then
    raise exception 'A master requires a known input format and Optimised quality' using errcode = '23514';
  end if;
  if new.asset_type = 'ORIGINAL' and
     (ph.upload_quality is distinct from 'ORIGINAL'::public.upload_quality or ph.input_format is distinct from 'JPEG'::public.input_format) then
    raise exception 'An original requires Original quality and JPEG input' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger media_assets_download before insert or update on public.media_assets
for each row execute function private.guard_download_asset();

create function private.photo_is_ready(p_photo_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.photos ph where ph.id = p_photo_id and ph.input_format is not null
    and exists (select 1 from public.media_assets a where a.photo_id=ph.id and a.asset_type='PREVIEW'
      and greatest(a.width,a.height)<=1920)
    and exists (select 1 from public.media_assets a where a.photo_id=ph.id and a.asset_type='THUMBNAIL'
      and greatest(a.width,a.height)<=320)
    and exists (select 1 from public.media_assets a where a.photo_id=ph.id and (
      (ph.upload_quality='OPTIMISED' and a.asset_type='MASTER' and a.mime_type='image/jpeg' and greatest(a.width,a.height)<=4000)
      or (ph.upload_quality='ORIGINAL' and ph.input_format='JPEG' and a.asset_type='ORIGINAL' and a.mime_type='image/jpeg')
    ))
  );
$$;
create or replace function public.get_reviewer_photos(p_session_token text, p_folder_id uuid default null)
returns table(photo_id uuid, folder_id uuid, original_filename text, "position" integer, assets jsonb, selection jsonb)
language plpgsql security definer set search_path = '' as $$
declare ctx record; location uuid;
begin
  select * into ctx from private.review_context(p_session_token);
  perform 1 from public.projects p where p.id = ctx.project_id for share;
  location := coalesce(p_folder_id, ctx.folder_id);
  if not private.folder_in_scope(location, ctx.project_id, ctx.folder_id) then
    raise exception 'Folder is not available in this share scope' using errcode = '42501';
  end if;
  return query
    select ph.id, ph.folder_id, ph.original_filename, ph.position,
      (select jsonb_agg(jsonb_build_object('asset_type', a.asset_type, 'storage_path', a.storage_path,
        'mime_type', a.mime_type, 'width', a.width, 'height', a.height, 'file_size', a.file_size)
        order by a.asset_type) from public.media_assets a where a.photo_id = ph.id),
      coalesce((select jsonb_build_object('status', se.status, 'comment', se.comment)
        from public.selections se where se.photo_id = ph.id and se.reviewer_id = ctx.reviewer_id),
        jsonb_build_object('status', 'UNREVIEWED', 'comment', null))
    from public.photos ph
    where ph.folder_id is not distinct from location
      and private.photo_in_scope(ph.id, ctx.project_id, ctx.folder_id)
      and private.photo_is_ready(ph.id)
    order by ph.position, ph.id;
  update public.reviewers set last_seen_at = now() where id = ctx.reviewer_id;
end;
$$;
create or replace function public.set_reviewer_selection(p_session_token text, p_photo_id uuid, p_status public.selection_status, p_comment text default null)
returns public.selections language plpgsql security definer set search_path = '' as $$
declare ctx record; result public.selections;
begin
  select * into ctx from private.review_context(p_session_token);
  perform 1 from public.projects p where p.id = ctx.project_id for share;
  if not private.photo_in_scope(p_photo_id, ctx.project_id, ctx.folder_id)
     or not private.photo_is_ready(p_photo_id) then
    raise exception 'Photo is not available in this share scope' using errcode = '42501';
  end if;
  insert into public.selections(reviewer_id, photo_id, status, comment)
    values(ctx.reviewer_id, p_photo_id, p_status, p_comment)
    on conflict(reviewer_id, photo_id) do update set status = excluded.status, comment = excluded.comment
    returning * into result;
  update public.reviewers set last_seen_at = now() where id = ctx.reviewer_id;
  return result;
end;
$$;
revoke all on all functions in schema private from public, anon, authenticated;
-- CREATE OR REPLACE preserves existing server-only RPC execution grants.
commit;
