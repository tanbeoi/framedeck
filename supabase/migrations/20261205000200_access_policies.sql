begin;
-- Remove automatic Supabase grants before allowing only the required operations.
do $$ declare t text; begin
  foreach t in array array['profiles','projects','folders','photos','media_assets','share_links','reviewers','selections'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant usage on schema public to anon, authenticated, service_role;
grant select on public.profiles to authenticated;
grant update(name) on public.profiles to authenticated;
create policy profiles_read on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_update on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

grant select, insert, update, delete on public.projects, public.folders, public.photos, public.share_links to authenticated;
create policy projects_owner on public.projects for all to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy folders_owner on public.folders for all to authenticated
using (exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())))
with check (exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())));
create policy photos_owner on public.photos for all to authenticated
using (exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())))
with check (exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())));
grant select on public.media_assets to authenticated;
-- Asset records are finalised by the server after verifying R2 objects.
create policy assets_owner on public.media_assets for select to authenticated
using (exists (select 1 from public.photos ph join public.projects p on p.id = ph.project_id where ph.id = photo_id and p.user_id = (select auth.uid())));
create policy share_links_owner on public.share_links for all to authenticated
using (exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())))
with check (exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())));

-- Photographers read results but cannot forge reviewer choices or read session hashes.
grant select(id, share_link_id, name, session_expires_at, created_at, last_seen_at) on public.reviewers to authenticated;
grant select on public.selections to authenticated;
create policy reviewers_owner_read on public.reviewers for select to authenticated
using (exists (select 1 from public.share_links s join public.projects p on p.id = s.project_id where s.id = share_link_id and p.user_id = (select auth.uid())));
create policy selections_owner_read on public.selections for select to authenticated
using (exists (select 1 from public.photos ph join public.projects p on p.id = ph.project_id where ph.id = photo_id and p.user_id = (select auth.uid())));
commit;
