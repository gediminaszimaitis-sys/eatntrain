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
  it('every migration in the repository is ordinary today', () => {
    const files = readdirSync(join(root, 'supabase', 'migrations')).filter((f) => f.endsWith('.sql'));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const r = spawnSync('node', [cli, join(root, 'supabase', 'migrations', f)], { encoding: 'utf8' });
      expect(`${f}: ${r.stdout}`).toMatch(/OK /);
      expect(r.status).toBe(0);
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
