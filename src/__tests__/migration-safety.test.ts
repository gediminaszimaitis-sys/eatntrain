/**
 * The safety check that decides which migrations may be applied to the real database automatically.
 * Runs the real command-line script on throw-away files. Only made-up SQL is used here.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(__dirname, '..', '..');
const cli = join(root, 'scripts', 'check-migration-safety.mjs');
let dir: string;
let n = 0;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'mig-safety-'));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function run(sql: string) {
  const file = join(dir, `m${n++}.sql`);
  writeFileSync(file, sql);
  const r = spawnSync('node', [cli, file], { encoding: 'utf8' });
  return { ok: r.status === 0, out: r.stdout };
}
const safe = (sql: string) => expect(run(sql)).toMatchObject({ ok: true });
const stopped = (sql: string, part?: string) => {
  const r = run(sql);
  expect(r.ok).toBe(false);
  expect(r.out).toMatch(/STOP/);
  if (part) expect(r.out).toContain(part);
};

describe('ordinary migrations pass', () => {
  it('the pending migrations (20261220..., 20261221 ai_usage) pass', () => {
    for (const f of ['20261220090000_log_meal.sql', '20261220090100_usda_reference_data_portions.sql', '20261221090000_ai_usage.sql', '20261221100000_ai_usage_service_role_grants.sql', '20261221110000_ai_usage_count_retries.sql']) {
      const r = spawnSync('node', [cli, join(root, 'supabase', 'migrations', f)], { encoding: 'utf8' });
      expect(`${f}: ${r.stdout}`).toMatch(/OK /);
      expect(r.status).toBe(0);
    }
  });

  it('every other migration is either ordinary or stopped with a reason (never silently skipped)', () => {
    const files = readdirSync(join(root, 'supabase', 'migrations')).filter((f) => f.endsWith('.sql'));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const r = spawnSync('node', [cli, join(root, 'supabase', 'migrations', f)], { encoding: 'utf8' });
      expect(r.stdout).toMatch(/^(OK|STOP) /);
    }
  });

  it('new tables, columns, indexes, functions, policies, constraints and grants to authenticated', () => {
    safe(`
      create table public.notes (id uuid primary key, user_id uuid not null references auth.users (id) on delete cascade);
      alter table public.notes enable row level security;
      alter table public.notes force row level security;
      alter table public.notes add column body text, add constraint c check (body <> '');
      alter table public.notes alter column body set default 'x';
      alter table public.notes alter column body drop not null;
      alter table public.notes drop constraint c;
      create index on public.notes (user_id);
      create policy notes_own on public.notes for select to authenticated using (user_id = auth.uid());
      create or replace function public.f() returns int language sql as $$ select 1 $$;
      drop function if exists public.old_f(int);
      drop trigger if exists t on public.notes;
      create trigger t before update on public.notes for each row execute function public.f();
      revoke all on public.notes from anon, authenticated;
      revoke execute on function public.f() from public, anon;
      grant select, insert on public.notes to authenticated;
      grant update (body) on public.notes to authenticated;
      insert into public.notes (id, user_id) values (gen_random_uuid(), gen_random_uuid());
      comment on table public.notes is 'Notes';
    `);
  });

  it('shared reference data may be updated, user data may not', () => {
    safe(`insert into public.reference_foods (name) values ('x') on conflict (name) do update set name = excluded.name;`);
    safe(`update public.reference_foods set name_lt = 'a' where name_lt is null;`);
    safe(`insert into public.portions (label) values ('x') on conflict (label) where user_id is null do update set label = excluded.label;`);
  });
});

describe('each dangerous kind is stopped', () => {
  it.each([
    ['DROP TABLE', 'drop table public.notes;'],
    ['DROP TABLE IF EXISTS', 'drop table if exists public.notes;'],
    ['DROP COLUMN', 'alter table public.notes drop column body;'],
    ['DROP without the word COLUMN', 'alter table public.notes drop body;'],
    ['DROP SCHEMA', 'drop schema private;'],
    ['DROP TYPE', 'drop type public.kind;'],
    ['DROP POLICY', 'drop policy notes_own on public.notes;'],
    ['DROP CONSTRAINT ... CASCADE', 'alter table public.notes drop constraint c cascade;'],
    ['DROP FUNCTION ... CASCADE', 'drop function public.f() cascade;'],
    ['TRUNCATE', 'truncate public.notes;'],
    ['DELETE', 'delete from public.notes;'],
    ['DELETE with USING text', 'delete from public.notes where true;'],
    ['column type change', 'alter table public.notes alter column body type integer using body::integer;'],
    ['column type change (SET DATA TYPE)', 'alter table public.notes alter column body set data type text;'],
    ['column type change without COLUMN', 'alter table public.notes alter body type text;'],
    ['RLS disabled', 'alter table public.notes disable row level security;'],
    ['RLS no force', 'alter table public.notes no force row level security;'],
    ['ALTER POLICY', 'alter policy notes_own on public.notes using (true);'],
    ['trigger disabled', 'alter table public.notes disable trigger t;'],
    ['rename column', 'alter table public.notes rename column body to text;'],
    ['rename table', 'alter table public.notes rename to notes2;'],
    ['grant to anon', 'grant select on public.notes to anon;'],
    ['grant to authenticated and anon', 'grant select on public.notes to authenticated, anon;'],
    ['grant to public', 'grant select on public.notes to public;'],
    ['grant execute to anon', 'grant execute on function public.f() to anon;'],
    ['default privileges to anon', 'alter default privileges in schema public grant select on tables to anon;'],
    ['grant delete', 'grant delete on public.notes to authenticated;'],
    ['grant all', 'grant all on public.notes to authenticated;'],
    ['policy for anon', 'create policy p on public.notes for select to anon using (true);'],
    ['UPDATE on a user table', "update public.log_entries set name = 'x';"],
    ['UPDATE with alias', "update public.log_entries as l set name = 'x';"],
    ['UPDATE ONLY', "update only public.notes set body = 'x';"],
    ['UPDATE inside a CTE-less multi-statement file', "create table a (id int);\nupdate public.profiles set sex = null;"],
    ['upsert on a user table', 'insert into public.notes (id) values (1) on conflict (id) do update set body = null;'],
    ['upsert on portions without the shared-rows condition', "insert into public.portions (label) values ('x') on conflict (label) do update set label = 'y';"],
    ['DO block with DROP TABLE', 'do $$ begin drop table public.notes; end $$;'],
    ['DO block with DELETE', 'do $$ begin delete from public.notes; end $$;'],
    ['DO block with UPDATE', "do $body$ begin update public.notes set body = 'x'; end $body$;"],
  ])('%s', (_name, sql) => stopped(sql));

  it('says the file and the line, in Lithuanian', () => {
    const r = run('create table a (id int);\n\ndrop table a;');
    expect(r.out).toMatch(/m\d+\.sql:3: .*DROP TABLE/);
    expect(r.out).toMatch(/TAIKYTI/);
  });
});

describe('bypasses found in review: all stopped', () => {
  const FN = 'create function public.f() returns void language plpgsql as $f$ begin delete from public.log_entries; end $f$;';
  it.each([
    ['1. DO block with two UPDATEs, only the first on a shared table', "do $$ begin update public.reference_foods set name_lt = 'a'; update public.log_entries set name = 'b'; end $$;"],
    ['2. DO block granting to anon', 'do $$ begin grant select on public.log_entries to anon; end $$;'],
    ['3. DO block with an upsert', 'do $$ begin insert into public.log_entries (id) values (1) on conflict (id) do update set name = null; end $$;'],
    ['4. DO block with MERGE', 'do $$ begin merge into public.log_entries l using public.t t on l.id = t.id when matched then update set name = t.name; end $$;'],
    ['5. function that deletes, then DO ... perform', `${FN}\ndo $$ begin perform public.f(); end $$;`],
    ['6. the same function called from INSERT ... SELECT', `${FN}\ninsert into public.t (a) select public.f();`],
    ['7. SECURITY DEFINER function', 'create function public.g() returns int language sql security definer as $$ select 1 $$;'],
    ['8. view without security_invoker', 'create view public.v as select * from public.log_entries;'],
    ['9. policy using (true) on a user table', 'create policy p on public.log_entries for select to authenticated using (true);'],
  ])('%s', (_n, sql) => stopped(sql));

  it('a DO block is never applied automatically, however harmless', () => {
    stopped("do $$ begin raise notice 'hi'; end $$;", 'DO blokas');
  });

  it('a function call in INSERT / UPDATE / ALTER TABLE / CREATE TABLE AS stops, harmless built-ins do not', () => {
    stopped('insert into public.t (a) values (public.f());', 'public.f');
    stopped('insert into public.t (a) select other.f();', 'other.f');
    stopped('insert into public.t (a) values (f());', 'f');
    stopped('update public.reference_foods set name_lt = public.f(name_lt);');
    stopped('alter table public.t add column a int default public.f();');
    stopped('alter table public.t add constraint c check (public.f(a));');
    stopped('create table public.t2 as select public.f() as a;');
    stopped('create materialized view public.mv as select 1;');
    safe("insert into public.t (id, a) values (gen_random_uuid(), lower('X')) on conflict (id) do nothing;");
    safe('alter table public.t add column a int default 0, add column u uuid default auth.uid(), add column n numeric(10, 2);');
    safe('alter table public.t add constraint fk foreign key (a, b) references public.o (a, b);');
    safe("insert into public.reference_foods (a) select v.a from (values (1), (2)) as v (a);");
  });

  it('SECURITY DEFINER stops also when written in ALTER FUNCTION; SECURITY INVOKER is fine', () => {
    stopped('alter function public.g() security definer;');
    safe('create function public.g() returns int language sql security invoker as $$ select 1 $$;');
  });

  it('views: only with security_invoker = true', () => {
    safe('create view public.v with (security_invoker = true) as select 1 as a;');
    safe('create or replace view public.v with (security_invoker = on) as select 1 as a;');
    stopped('create view public.v with (security_invoker = false) as select 1 as a;');
    stopped('create view public.v with (security_barrier = true) as select 1 as a;');
    stopped('create or replace view public.v as select 1 as a;');
    stopped('alter view public.v set (security_invoker = false);');
  });

  it('policies: always "to authenticated"; user tables also need auth.uid()', () => {
    safe('create policy p on public.log_entries for select to authenticated using ((select auth.uid()) = user_id);');
    safe('create policy p on public.reference_foods for select to authenticated using (true);');
    stopped('create policy p on public.log_entries for select using ((select auth.uid()) = user_id);', 'to authenticated');
    stopped('create policy p on public.log_entries for select to authenticated, anon using ((select auth.uid()) = user_id);');
    stopped('create policy p on public.log_entries for select to public using ((select auth.uid()) = user_id);');
    stopped('create policy p on public.log_entries for update to authenticated using (true);', 'auth.uid');
    stopped('create policy p on public.reference_foods for update to authenticated using (true);');
    stopped('create policy p on public.log_entries for select to authenticated using (user_id is not null);');
  });

  it('every match is reported, not only the first', () => {
    const r = run('update public.reference_foods set a = 1;\nupdate public.log_entries set a = 1;\nupdate public.profiles set a = 1;');
    expect(r.out).toMatch(/:2: /);
    expect(r.out).toMatch(/:3: /);
    const g = run('grant select on public.a to authenticated, anon, public;');
    expect((g.out.match(/STOP/g) ?? []).length).toBeGreaterThanOrEqual(2);
    const d = run('alter table public.t drop column a, drop column b, drop column c;');
    expect((d.out.match(/STOP/g) ?? []).length).toBe(3);
  });
});

describe('comments and text in the SQL do not fool the check', () => {
  it('danger only inside comments or text does not stop a safe migration', () => {
    safe(`
      -- drop table public.notes;
      /* delete from public.notes; /* nested: truncate x; */ still comment: drop schema s; */
      create table a (id int);
      comment on table a is 'drop table a; delete from a; grant select on a to anon';
      comment on table a is $$ drop table a; update a set id = 1; $$;
      insert into a values ('it''s; delete from a');
      select_not_used_here_ok_as_name_in_text_only_marker;
    `.replace('select_not_used_here_ok_as_name_in_text_only_marker;', ''));
  });

  it('a function body is not run when the migration is applied, so it may mention DELETE or UPDATE', () => {
    safe(`create function public.f() returns void language plpgsql as $f$ begin delete from public.tmp; update public.t set a = 1; end $f$;`);
  });

  it('quoted names that look like keywords are not keywords', () => {
    safe('create table public."drop" ("delete" int, "truncate" int);');
  });

  it('danger hidden after a comment or a text is still found', () => {
    stopped("-- harmless\ninsert into a values ('x'); /* c */ drop table a;", 'DROP TABLE');
    stopped("select 1 as \"x\"; drop table a; -- trailing");
    stopped("create table a (t text default 'a;b'); delete from a;", 'DELETE');
    stopped("comment on table a is 'it''s ok'; drop table a;");
    stopped("create table a (t text default E'it\\'s'); drop table a;");
    stopped('/* open ... */ drop table a; -- ok\n');
  });

  it('a DELETE foreign-key action is not a DELETE, but a real DELETE next to it is', () => {
    safe('create table b (a_id int references a (id) on delete cascade);');
    stopped('create table b (a_id int references a (id) on delete cascade); delete from b;');
  });
});

describe('unclear cases are stopped', () => {
  it.each([
    ['unterminated comment', 'create table a (id int); /* never closed'],
    ['unterminated text', "create table a (t text default 'abc);"],
    ['unterminated $$', 'create function f() returns int as $$ select 1;'],
    ['dynamic SQL in a DO block', "do $$ begin execute 'drop table a'; end $$;"],
    ['dynamic SQL built from text', "do $$ begin execute format('drop %s', 'table a'); end $$;"],
    ['psql command', '\\i other.sql'],
    ['a command that is not on the list (select)', "select cron.schedule('x', '* * * * *', 'delete from a');"],
    ['a command that is not on the list (with)', 'with x as (select 1) delete from a using x;'],
    ['role change', "alter role authenticator set statement_timeout = '1s';"],
    ['an unknown word', 'vacuum full a;'],
  ])('%s', (_name, sql) => stopped(sql));
});
