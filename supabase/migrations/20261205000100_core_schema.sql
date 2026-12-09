begin;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create type public.share_scope as enum ('PROJECT', 'FOLDER');
create type public.asset_type as enum ('PREVIEW', 'THUMBNAIL');
create type public.selection_status as enum ('REJECT', 'KEEP', 'MUST_HAVE');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '' check (char_length(name) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index projects_user_id_idx on public.projects(user_id);
create table public.folders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  parent_folder_id uuid,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  position integer not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, project_id),
  foreign key (parent_folder_id, project_id) references public.folders(id, project_id),
  check (parent_folder_id is distinct from id)
);
create index folders_parent_idx on public.folders(project_id, parent_folder_id);
create table public.photos (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  folder_id uuid,
  original_filename text not null check (char_length(btrim(original_filename)) between 1 and 1024),
  original_width integer check (original_width > 0),
  original_height integer check (original_height > 0),
  position integer not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  foreign key (folder_id, project_id) references public.folders(id, project_id),
  check ((original_width is null) = (original_height is null))
);
create index photos_folder_idx on public.photos(project_id, folder_id);
create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.photos(id) on delete cascade,
  asset_type public.asset_type not null,
  storage_path text not null unique check (char_length(storage_path) between 1 and 2048 and storage_path !~ '^[a-zA-Z]+://'),
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  file_size bigint not null check (file_size > 0),
  created_at timestamptz not null default now(),
  unique (photo_id, asset_type)
);
create table public.share_links (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  folder_id uuid,
  scope public.share_scope not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (folder_id, project_id) references public.folders(id, project_id),
  check ((scope = 'PROJECT' and folder_id is null) or (scope = 'FOLDER' and folder_id is not null))
);
create index share_links_project_idx on public.share_links(project_id);
create index share_links_folder_idx on public.share_links(folder_id, project_id);
create table public.reviewers (
  id uuid primary key default gen_random_uuid(),
  share_link_id uuid not null references public.share_links(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  session_token_hash text not null unique check (session_token_hash ~ '^[0-9a-f]{64}$'),
  session_expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index reviewers_share_link_idx on public.reviewers(share_link_id);
create table public.selections (
  id uuid primary key default gen_random_uuid(),
  reviewer_id uuid not null references public.reviewers(id) on delete cascade,
  photo_id uuid not null references public.photos(id) on delete cascade,
  status public.selection_status not null,
  comment text check (char_length(comment) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (reviewer_id, photo_id)
);
create index selections_photo_idx on public.selections(photo_id);

create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end;
$$;
create trigger profiles_touch before update on public.profiles for each row execute function private.touch_updated_at();
create trigger projects_touch before update on public.projects for each row execute function private.touch_updated_at();
create trigger folders_touch before update on public.folders for each row execute function private.touch_updated_at();
create trigger selections_touch before update on public.selections for each row execute function private.touch_updated_at();

-- Serialise hierarchy edits per project so simultaneous moves cannot form a cycle.
create function private.guard_project_tree() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if TG_OP = 'UPDATE' then
    if new.id <> old.id or new.project_id <> old.project_id then
      raise exception 'IDs and project membership cannot be changed' using errcode = '23514';
    end if;
  end if;
  perform 1 from public.projects where id = new.project_id for update;
  if TG_TABLE_NAME = 'folders' then
   if new.parent_folder_id is not null then
    if exists (
      with recursive ancestors as (
        select id, parent_folder_id from public.folders where id = new.parent_folder_id and project_id = new.project_id
        union
        select f.id, f.parent_folder_id from public.folders f join ancestors a on f.id = a.parent_folder_id
      ) select 1 from ancestors where id = new.id
    ) then raise exception 'Folder move would create a cycle' using errcode = '23514'; end if;
   end if;
  end if;
  return new;
end;
$$;
create trigger folders_tree before insert or update on public.folders for each row execute function private.guard_project_tree();
create trigger photos_tree before insert or update on public.photos for each row execute function private.guard_project_tree();

create function private.guard_project_owner() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.id <> old.id or new.user_id <> old.user_id then
    raise exception 'Project ownership cannot be transferred' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger projects_owner before update on public.projects for each row execute function private.guard_project_owner();
create function private.guard_share_target() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.id, new.project_id, new.folder_id, new.scope, new.token_hash)
     is distinct from (old.id, old.project_id, old.folder_id, old.scope, old.token_hash) then
    raise exception 'Share target and token are immutable; create a new link' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger share_links_target before update on public.share_links for each row execute function private.guard_share_target();

-- Name is display metadata only; never use it to assign permissions.
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, name) values (new.id, left(coalesce(new.raw_user_meta_data ->> 'name', ''), 200));
  return new;
end;
$$;
create trigger framedeck_auth_profile after insert on auth.users for each row execute function private.handle_new_user();
insert into public.profiles(id, name)
select id, left(coalesce(raw_user_meta_data ->> 'name', ''), 200) from auth.users
on conflict (id) do nothing;

-- Close all direct access in the same transaction that creates the tables.
-- This is important even if the next policy migration has not been applied yet.
do $$ declare t text; begin
  foreach t in array array['profiles','projects','folders','photos','media_assets','share_links','reviewers','selections'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on all functions in schema private from public, anon, authenticated;
commit;
