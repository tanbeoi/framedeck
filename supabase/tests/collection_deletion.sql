\set ON_ERROR_STOP on
begin;
create function pg_temp.check_true(ok boolean, label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %', label; end if; raise notice 'PASS: %', label; end $$;
create function pg_temp.expect_error(command text, expected text, label text) returns void language plpgsql as $$
begin
  begin execute command; exception when others then
    if sqlstate = expected then raise notice 'PASS: %', label; return; end if;
    raise exception 'FAIL: %, expected %, got %: %', label, expected, sqlstate, sqlerrm;
  end;
  raise exception 'FAIL: %, expected an error', label;
end $$;

insert into auth.users(id) values ('00000000-0000-0000-0000-000000000071'),('00000000-0000-0000-0000-000000000072');
insert into public.projects(id,user_id,name) values
('10000000-0000-0000-0000-000000000071','00000000-0000-0000-0000-000000000071','Empty shoot'),
('10000000-0000-0000-0000-000000000072','00000000-0000-0000-0000-000000000071','Has photo');
insert into public.folders(project_id,name) values ('10000000-0000-0000-0000-000000000071','Empty folder');
insert into public.photos(project_id,original_filename) values ('10000000-0000-0000-0000-000000000072','source.jpg');
set local role anon;
select pg_temp.expect_error($q$select public.delete_empty_project('10000000-0000-0000-0000-000000000071')$q$,'42501','Anonymous cannot delete project');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000072',true);
select pg_temp.expect_error($q$select public.delete_empty_project('10000000-0000-0000-0000-000000000071')$q$,'P0002','Other photographer cannot delete project');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000071',true);
select pg_temp.expect_error('delete from public.projects','42501','Direct deletion cannot bypass photo guard');
select pg_temp.expect_error($q$select public.delete_empty_project('10000000-0000-0000-0000-000000000072')$q$,'23503','Photo-containing project is preserved');
select public.delete_empty_project('10000000-0000-0000-0000-000000000071');
select pg_temp.check_true((select count(*)=0 from public.folders),'Empty folders cascade with project');
select pg_temp.check_true((select count(*)=1 from public.projects),'Project with photo remains');
rollback;
