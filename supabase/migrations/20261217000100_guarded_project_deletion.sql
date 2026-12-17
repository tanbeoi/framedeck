begin;
-- Deleting projects with stored photos requires a future R2 cleanup workflow.
-- Locking the project coordinates with photo/folder insertion and moves.
create function public.delete_empty_project(p_project_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare deleted_id uuid;
begin
  select id into deleted_id from public.projects
    where id = p_project_id and user_id = (select auth.uid()) for update;
  if not found then raise exception 'Project not found' using errcode = 'P0002'; end if;
  if exists (select 1 from public.photos where project_id = p_project_id) then
    raise exception 'Project contains photos; storage cleanup required' using errcode = '23503';
  end if;
  delete from public.projects where id = deleted_id;
  return deleted_id;
end;
$$;
revoke all on function public.delete_empty_project(uuid) from public, anon;
grant execute on function public.delete_empty_project(uuid) to authenticated;
-- Prevent direct API deletion from bypassing the guard.
revoke delete on public.projects from authenticated;
commit;
