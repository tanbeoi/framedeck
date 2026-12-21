begin;
alter table public.photos add column photographer_selected boolean not null default false,
  add constraint photographer_choice check (not (photographer_selected and is_hidden_from_clients));
-- Prevent a direct API delete from skipping the cleanup transaction.
revoke delete on public.photos from public, anon, authenticated;

create table private.photo_deletion_jobs (
  id uuid primary key default gen_random_uuid(),
  storage_keys text[] not null,
  created_at timestamptz not null default now()
);
revoke all on private.photo_deletion_jobs from public, anon, authenticated;
alter table private.photo_deletion_jobs enable row level security;

-- The server supplies the authenticated photographer ID. Check every confirmed
-- photo and its expected decision before changing any member of the batch.
create function public.cull_photos(p_owner_id uuid, p_project_id uuid, p_folder_id uuid,
  p_action text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ids uuid[]; matched integer; job private.photo_deletion_jobs; keys text[];
begin
  if p_action is null or p_action not in ('SELECTED','REJECTED','UNREVIEWED','DELETE')
    or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)=0 then
    raise exception 'Invalid culling request' using errcode='22023';
  end if;
  perform 1 from public.projects where id=p_project_id and user_id=p_owner_id for update;
  if not found then raise exception 'Unknown project' using errcode='42501'; end if;
  select array_agg(distinct (x->>'id')::uuid) into ids from jsonb_array_elements(p_items) x;
  perform 1 from public.photos ph where ph.id=any(ids) and ph.project_id=p_project_id
    and ph.folder_id is not distinct from p_folder_id order by ph.id for update;
  get diagnostics matched = row_count;
  if matched <> jsonb_array_length(p_items) or exists (
    select 1 from jsonb_array_elements(p_items) x join public.photos p on p.id=(x->>'id')::uuid
    where x->>'status' is distinct from case when p.is_hidden_from_clients then 'REJECTED'
      when p.photographer_selected then 'SELECTED' else 'UNREVIEWED' end
  ) then raise exception 'Photos or decisions have changed' using errcode='40001'; end if;

  if p_action='DELETE' then
    select array_agg(storage_path) into keys from public.media_assets where photo_id=any(ids);
    if keys is not null then
      insert into private.photo_deletion_jobs(storage_keys) values(keys) returning * into job;
    end if;
    -- Invalidate finished upload retries. Keep staging keys available to the
    -- existing expiry worker until previously signed PUTs have expired.
    update private.photo_uploads set status='cancelled', cleaned_at=null
      where id=any(ids) and owner_id=p_owner_id and project_id=p_project_id;
    delete from public.photos where id=any(ids);
  else
    update public.photos set is_hidden_from_clients=p_action='REJECTED',
      photographer_selected=p_action='SELECTED' where id=any(ids);
  end if;
  return jsonb_build_object('jobId',job.id,'keys',coalesce(keys,'{}'::text[]));
end;
$$;
create function public.pending_photo_deletions() returns jsonb
language sql security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('jobId',id,'keys',storage_keys)), '[]'::jsonb)
  from (select * from private.photo_deletion_jobs order by created_at limit 50) jobs;
$$;
create function public.finish_photo_deletion(p_job_id uuid) returns void
language sql security definer set search_path='' as $$
  delete from private.photo_deletion_jobs where id=p_job_id;
$$;
revoke all on function public.cull_photos(uuid,uuid,uuid,text,jsonb),public.pending_photo_deletions(),
  public.finish_photo_deletion(uuid) from public,anon,authenticated;
grant execute on function public.cull_photos(uuid,uuid,uuid,text,jsonb),public.pending_photo_deletions(),
  public.finish_photo_deletion(uuid) to service_role;
commit;
