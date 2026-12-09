begin;
-- These functions are called only from future Next.js Route Handlers using a
-- server-only service key. They validate bearer credentials even though the
-- calling database role can bypass RLS. No account is required for reviewers.
create function private.photo_in_scope(p_photo_id uuid, p_project_id uuid, p_folder_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.photos ph where ph.id = p_photo_id and ph.project_id = p_project_id
    and (p_folder_id is null or ph.folder_id in (
      with recursive subtree as (
        select id from public.folders where id = p_folder_id and project_id = p_project_id
        union
        select f.id from public.folders f join subtree s on f.parent_folder_id = s.id where f.project_id = p_project_id
      ) select id from subtree
    ))
  );
$$;
create function private.review_context(p_session_token text)
returns table(reviewer_id uuid, project_id uuid, folder_id uuid)
language plpgsql security definer set search_path = '' as $$
begin
  if p_session_token is null or char_length(p_session_token) <> 64 then
    raise exception 'Invalid or expired reviewer session' using errcode = '42501';
  end if;
  return query
    select r.id, s.project_id, s.folder_id from public.reviewers r
    join public.share_links s on s.id = r.share_link_id
    where r.session_token_hash = encode(extensions.digest(p_session_token, 'sha256'), 'hex')
      and r.session_expires_at > now() and s.revoked_at is null
      and (s.expires_at is null or s.expires_at > now())
    for share of r, s;
  if not found then raise exception 'Invalid or expired reviewer session' using errcode = '42501'; end if;
end;
$$;
create function public.create_reviewer_session(p_share_token text, p_name text)
returns table(reviewer_id uuid, session_token text, session_expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare link public.share_links; new_token text; new_id uuid; expiry timestamptz;
begin
  if p_share_token is null or char_length(p_share_token) not between 32 and 512 then
    raise exception 'Invalid or expired share link' using errcode = '42501';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 200 then
    raise exception 'Reviewer name must contain 1 to 200 characters' using errcode = '22023';
  end if;
  select * into link from public.share_links s
    where s.token_hash = encode(extensions.digest(p_share_token, 'sha256'), 'hex')
      and s.revoked_at is null and (s.expires_at is null or s.expires_at > now()) for share;
  if not found then raise exception 'Invalid or expired share link' using errcode = '42501'; end if;
  new_token := encode(extensions.gen_random_bytes(32), 'hex');
  expiry := least(now() + interval '7 days', coalesce(link.expires_at, 'infinity'::timestamptz));
  insert into public.reviewers(share_link_id, name, session_token_hash, session_expires_at)
    values(link.id, btrim(p_name), encode(extensions.digest(new_token, 'sha256'), 'hex'), expiry)
    returning id into new_id;
  return query select new_id, new_token, expiry;
end;
$$;
create function public.get_reviewer_photos(p_session_token text)
returns table(photo_id uuid, folder_id uuid, original_filename text, "position" integer, assets jsonb, selection jsonb)
language plpgsql security definer set search_path = '' as $$
declare ctx record;
begin
  select * into ctx from private.review_context(p_session_token);
  perform 1 from public.projects p where p.id = ctx.project_id for share;
  return query
    select ph.id, ph.folder_id, ph.original_filename, ph.position,
      (select jsonb_agg(jsonb_build_object('asset_type', a.asset_type, 'storage_path', a.storage_path,
        'mime_type', a.mime_type, 'width', a.width, 'height', a.height, 'file_size', a.file_size)
        order by a.asset_type) from public.media_assets a where a.photo_id = ph.id),
      (select jsonb_build_object('status', se.status, 'comment', se.comment)
        from public.selections se where se.photo_id = ph.id and se.reviewer_id = ctx.reviewer_id)
    from public.photos ph
    where private.photo_in_scope(ph.id, ctx.project_id, ctx.folder_id)
      and (select count(*) from public.media_assets a where a.photo_id = ph.id) = 2
    order by ph.position, ph.id;
  update public.reviewers set last_seen_at = now() where id = ctx.reviewer_id;
end;
$$;
create function public.set_reviewer_selection(p_session_token text, p_photo_id uuid, p_status public.selection_status, p_comment text default null)
returns public.selections language plpgsql security definer set search_path = '' as $$
declare ctx record; result public.selections;
begin
  select * into ctx from private.review_context(p_session_token);
  -- Coordinate with folder/photo moves, which exclusively lock this project.
  perform 1 from public.projects p where p.id = ctx.project_id for share;
  if not private.photo_in_scope(p_photo_id, ctx.project_id, ctx.folder_id)
     or (select count(*) from public.media_assets where photo_id = p_photo_id) <> 2 then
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
revoke all on function public.create_reviewer_session(text, text) from public, anon, authenticated;
revoke all on function public.get_reviewer_photos(text) from public, anon, authenticated;
revoke all on function public.set_reviewer_selection(text, uuid, public.selection_status, text) from public, anon, authenticated;
grant execute on function public.create_reviewer_session(text, text) to service_role;
grant execute on function public.get_reviewer_photos(text) to service_role;
grant execute on function public.set_reviewer_selection(text, uuid, public.selection_status, text) to service_role;
commit;
