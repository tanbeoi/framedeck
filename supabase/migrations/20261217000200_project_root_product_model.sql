begin;
-- Existing projects, folders, photos and links keep their IDs and locations.
-- Unknown historical input formats stay null; do not guess from file extensions.
create type public.input_format as enum ('JPEG', 'RAW', 'PNG', 'WEBP', 'HEIC');
alter table public.photos
  add column input_format public.input_format,
  add column is_hidden_from_clients boolean not null default false;

-- Replace the enum transactionally so ORIGINAL can be used in this migration.
alter type public.asset_type rename to asset_type_legacy;
create type public.asset_type as enum ('PREVIEW', 'THUMBNAIL', 'ORIGINAL');
alter table public.media_assets alter column asset_type type public.asset_type
  using asset_type::text::public.asset_type;
drop type public.asset_type_legacy;

-- Only the server finalises asset records after verifying uploaded objects.
-- Lock the photo to coordinate with format changes and original-asset inserts.
create function private.guard_original_asset() returns trigger
language plpgsql security definer set search_path = '' as $$
declare format public.input_format;
begin
  select ph.input_format into format from public.photos ph where ph.id = new.photo_id for share;
  if new.asset_type = 'ORIGINAL' and
     (format is distinct from 'JPEG'::public.input_format or new.mime_type <> 'image/jpeg') then
    raise exception 'Original assets are permitted only for JPEG inputs' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger media_assets_original before insert or update on public.media_assets
for each row execute function private.guard_original_asset();
create function private.guard_photo_input_format() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.input_format is distinct from 'JPEG'::public.input_format and exists (
    select 1 from public.media_assets where photo_id = new.id and asset_type = 'ORIGINAL'
  ) then raise exception 'A retained original requires a JPEG input' using errcode = '23514'; end if;
  return new;
end;
$$;
create trigger photos_input_format before update of input_format on public.photos
for each row execute function private.guard_photo_input_format();

-- Preserve the exact historical choice before consolidating KEEP/MUST_HAVE.
-- This private audit table is not exposed through the Data API.
create table private.selection_status_migration_backup (
  selection_id uuid primary key references public.selections(id) on delete cascade,
  legacy_status text not null,
  migrated_at timestamptz not null default now()
);
insert into private.selection_status_migration_backup(selection_id, legacy_status)
select id, status::text from public.selections;
revoke all on private.selection_status_migration_backup from public, anon, authenticated;
drop function public.set_reviewer_selection(text, uuid, public.selection_status, text);
alter type public.selection_status rename to selection_status_legacy;
create type public.selection_status as enum ('UNREVIEWED', 'SELECTED', 'REJECTED');
alter table public.selections alter column status type public.selection_status
using (case status::text when 'REJECT' then 'REJECTED' else 'SELECTED' end)::public.selection_status;
drop type public.selection_status_legacy;

create function private.folder_in_scope(p_folder_id uuid, p_project_id uuid, p_scope_folder_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_folder_id is null then p_scope_folder_id is null else exists (
    select 1 from public.folders f where f.id = p_folder_id and f.project_id = p_project_id
    and (p_scope_folder_id is null or f.id in (
      with recursive subtree as (
        select id from public.folders where id = p_scope_folder_id and project_id = p_project_id
        union
        select child.id from public.folders child join subtree s on child.parent_folder_id = s.id
        where child.project_id = p_project_id
      ) select id from subtree
    ))
  ) end;
$$;
create or replace function private.photo_in_scope(p_photo_id uuid, p_project_id uuid, p_folder_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.photos ph
    where ph.id = p_photo_id and ph.project_id = p_project_id and not ph.is_hidden_from_clients
      and private.folder_in_scope(ph.folder_id, p_project_id, p_folder_id));
$$;

-- Each request rechecks live scope after taking the same project lock as moves.
-- Omitting location opens the share's folder (or the project root).
drop function public.get_reviewer_photos(text);
create function public.get_reviewer_photos(p_session_token text, p_folder_id uuid default null)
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
      and exists (select 1 from public.media_assets a where a.photo_id = ph.id and a.asset_type = 'PREVIEW')
      and exists (select 1 from public.media_assets a where a.photo_id = ph.id and a.asset_type = 'THUMBNAIL')
    order by ph.position, ph.id;
  update public.reviewers set last_seen_at = now() where id = ctx.reviewer_id;
end;
$$;
create function public.get_reviewer_folders(p_session_token text, p_parent_folder_id uuid default null)
returns table(folder_id uuid, name text)
language plpgsql security definer set search_path = '' as $$
declare ctx record; location uuid;
begin
  select * into ctx from private.review_context(p_session_token);
  perform 1 from public.projects p where p.id = ctx.project_id for share;
  location := coalesce(p_parent_folder_id, ctx.folder_id);
  if not private.folder_in_scope(location, ctx.project_id, ctx.folder_id) then
    raise exception 'Folder is not available in this share scope' using errcode = '42501';
  end if;
  return query select f.id, f.name from public.folders f
    where f.project_id = ctx.project_id and f.parent_folder_id is not distinct from location
    order by f.position, f.name, f.id;
end;
$$;
create function public.set_reviewer_selection(p_session_token text, p_photo_id uuid, p_status public.selection_status, p_comment text default null)
returns public.selections language plpgsql security definer set search_path = '' as $$
declare ctx record; result public.selections;
begin
  select * into ctx from private.review_context(p_session_token);
  perform 1 from public.projects p where p.id = ctx.project_id for share;
  if not private.photo_in_scope(p_photo_id, ctx.project_id, ctx.folder_id)
     or not exists (select 1 from public.media_assets where photo_id = p_photo_id and asset_type = 'PREVIEW')
     or not exists (select 1 from public.media_assets where photo_id = p_photo_id and asset_type = 'THUMBNAIL') then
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
revoke all on function public.get_reviewer_photos(text, uuid) from public, anon, authenticated;
revoke all on function public.get_reviewer_folders(text, uuid) from public, anon, authenticated;
revoke all on function public.set_reviewer_selection(text, uuid, public.selection_status, text) from public, anon, authenticated;
grant execute on function public.get_reviewer_photos(text, uuid) to service_role;
grant execute on function public.get_reviewer_folders(text, uuid) to service_role;
grant execute on function public.set_reviewer_selection(text, uuid, public.selection_status, text) to service_role;
commit;
