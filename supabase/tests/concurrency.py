"""Run against the same disposable, migrated DB as access.sql. Uses psql only.
Set PGHOST, PGPORT, PGDATABASE and PGUSER to that DB, never a production project.
"""
import subprocess
import time


def sql(command, check=True):
    return subprocess.run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-c', command], capture_output=True, text=True, check=check)


sql("""
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000099');
insert into public.projects(id,user_id,name) values ('10000000-0000-0000-0000-000000000099','00000000-0000-0000-0000-000000000099','Concurrent moves');
insert into public.folders(id,project_id,name) values
('20000000-0000-0000-0000-000000000098','10000000-0000-0000-0000-000000000099','A'),
('20000000-0000-0000-0000-000000000099','10000000-0000-0000-0000-000000000099','B');
""")
try:
    first = subprocess.Popen(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-c', """
      begin; set local statement_timeout = '5s';
      update public.folders set parent_folder_id = '20000000-0000-0000-0000-000000000099' where id = '20000000-0000-0000-0000-000000000098';
      select pg_sleep(0.5); commit;
    """], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    time.sleep(0.1)
    second = sql("""
      begin; set local statement_timeout = '5s';
      update public.folders set parent_folder_id = '20000000-0000-0000-0000-000000000098' where id = '20000000-0000-0000-0000-000000000099';
      commit;
    """, check=False)
    first.communicate(timeout=10)
    assert (first.returncode == 0) != (second.returncode == 0), 'Exactly one conflicting move must succeed'
    result = sql("""with recursive chain as (
      select id, parent_folder_id, array[id] as path, false as cycle from public.folders
      where project_id = '10000000-0000-0000-0000-000000000099'
      union all
      select f.id,f.parent_folder_id,c.path || f.id,f.id = any(c.path)
      from public.folders f join chain c on f.id = c.parent_folder_id where not c.cycle
    ) select count(*) from chain where cycle;""")
    assert result.stdout.splitlines()[2].strip() == '0', result.stdout
    print('PASS: simultaneous opposing folder moves cannot create a cycle')
finally:
    sql("delete from auth.users where id = '00000000-0000-0000-0000-000000000099';")
