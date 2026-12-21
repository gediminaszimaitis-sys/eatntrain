import { execFileSync, execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const root = join(__dirname, '../..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const tracked = (): string[] =>
  execSync('git ls-files -co --exclude-standard', { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter((f) => f && !/\.(png|jpg|jpeg|ico|ttf|woff2?|lock)$|package-lock\.json$/.test(f));

describe('no secrets in the repository', () => {
  const files = tracked().filter((f) => !f.startsWith('src/__tests__/') && !f.startsWith('node_modules/'));

  it('has files to scan', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it('holds no JWT, no secret key and no database password', () => {
    const bad: string[] = [];
    for (const f of files) {
      const text = readFileSync(join(root, f), 'utf8');
      if (/eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{10,}\./.test(text)) bad.push(`${f}: JWT`);
      if (/sb_secret_[A-Za-z0-9_-]{10,}/.test(text)) bad.push(`${f}: sb_secret_ raktas`);
      for (const m of text.matchAll(/postgres(?:ql)?:\/\/([^/\s:@]+):([^@\s]+)@([^/\s:]+)/g)) {
        const [, , password, host] = m;
        const placeholder = /^[[<{$%]/.test(password) || /^(x+|password|slaptazodis|postgres)$/i.test(password);
        if (!placeholder && host !== '127.0.0.1' && host !== 'localhost') bad.push(`${f}: ${m[0].slice(0, 30)}…`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('mentions the Supabase access-token variable only where the scoped token is explained or used', () => {
    const allowed = ['docs/SPRENDIMAI.md', 'docs/AI-NUOTRAUKA.md', '.github/workflows/functions-deploy.yml'];
    expect(files.filter((f) => /SUPABASE_ACCESS_TOKEN/.test(readFileSync(join(root, f), 'utf8')) && !allowed.includes(f))).toEqual([]);
  });

  it('the function-publishing workflow uses only the scoped token secret, only after green tests of main, and never for pull requests', () => {
    const wf = read('.github/workflows/functions-deploy.yml');
    expect(wf).toMatch(/SUPABASE_ACCESS_TOKEN: \$\{\{ secrets\.SUPABASE_FUNCTIONS_TOKEN \}\}/);
    expect(wf.match(/SUPABASE_ACCESS_TOKEN/g)).toHaveLength(1);
    expect(wf).toMatch(/workflow_run:\s+workflows: \[check\]/);
    expect(wf).toMatch(/head_branch == 'main'/);
    expect(wf).toMatch(/head_repository\.full_name == github\.repository/);
    expect(wf).not.toMatch(/pull_request/);
    expect(wf).not.toMatch(/SUPABASE_DB_URL|BACKUP_PASSPHRASE|service_role|ANTHROPIC_API_KEY/i);
  });

  it('keeps env files and private data out of git', () => {
    const ignore = read('.gitignore');
    expect(ignore).toMatch(/^\.env$/m);
    expect(ignore).toMatch(/^\.env\.\*$/m);
    expect(ignore).toMatch(/^private\//m);
    expect(files.filter((f) => /(^|\/)\.env(\.|$)/.test(f) && f !== '.env.example')).toEqual([]);
  });

  it('keeps the secret key out of the app code: only publishable settings are read, and "service_role" appears only where it is refused', () => {
    const appFiles = files.filter((f) => /^(app|src)\//.test(f) && !f.startsWith('src/__tests__/') && !f.startsWith('src/test-utils/'));
    expect(appFiles.length).toBeGreaterThan(30);
    const mentions: string[] = [];
    for (const f of appFiles) {
      const text = readFileSync(join(root, f), 'utf8');
      expect(`${f}: ${/process\.env\.(?!EXPO_PUBLIC_)/.test(text)}`).toBe(`${f}: false`);
      if (/service_role/i.test(text)) mentions.push(f);
    }
    expect(mentions).toEqual(['src/config/app-mode.ts']);
  });
});

describe('the real database is only touched by hand, from main, after a dry-run', () => {
  const wf = read('.github/workflows/db-migrate.yml');
  const onBlock = wf.slice(wf.indexOf('\non:'), wf.indexOf('\npermissions:'));

  it('has exactly one trigger: workflow_dispatch', () => {
    const triggers = [...onBlock.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]);
    expect(triggers).toEqual(['workflow_dispatch']);
  });

  it('refuses to run from any branch but main', () => {
    expect(wf).toMatch(/if: github\.ref != 'refs\/heads\/main'/);
    expect(wf).toMatch(/ref: main/);
  });

  it('shows a dry-run first and applies only with the word TAIKYTI and the check code', () => {
    const dry = wf.indexOf('db push --dry-run');
    const apply = wf.indexOf('db push --yes');
    expect(dry).toBeGreaterThan(0);
    expect(apply).toBeGreaterThan(dry);
    expect(wf).toMatch(/if: success\(\) && inputs\.confirm == 'TAIKYTI' && inputs\.code == steps\.code\.outputs\.value/);
  });

  it('stops when the dry-run fails: pipefail, no check code shown, nothing applied', () => {
    const dry = wf.slice(wf.indexOf('- name: Dry-run'), wf.indexOf('- name: Apply'));
    expect(dry).toMatch(/shell: bash/);
    expect(dry).toMatch(/set -euo pipefail/);
    // the CLI prints the list of pending migrations on stderr: it must reach the summary
    expect(dry).toMatch(/--dry-run --db-url "\$SUPABASE_DB_URL" 2>&1 \| tee/);
    // the summary with the check code is written after the dry-run command, so a failure stops before it
    expect(dry.indexOf('db push --dry-run')).toBeLessThan(dry.indexOf('GITHUB_STEP_SUMMARY'));
    const apply = wf.slice(wf.indexOf('- name: Apply'), wf.indexOf('- name: Not applied'));
    expect(apply).toMatch(/if: success\(\) &&/);
  });

  it('hides the password itself in the log, not only the whole address', () => {
    // the masking code lives in one tested script (src/__tests__/backup-scripts.test.ts)
    expect(wf).toMatch(/scripts\/mask-db-url\.sh/);
    expect(wf.indexOf('mask-db-url.sh')).toBeLessThan(wf.indexOf('db push'));
  });

  it('uses the pooler address from the secret SUPABASE_DB_URL, not the account-wide token', () => {
    expect(wf).toMatch(/--db-url "\$SUPABASE_DB_URL"/);
    expect(wf).toMatch(/secrets\.SUPABASE_DB_URL/);
    expect(wf).not.toMatch(/ACCESS_TOKEN|supabase login|link --project-ref/);
  });

  it('never applies the fictional seed and never takes typed input straight into a shell', () => {
    expect(wf).not.toMatch(/--include-seed|seed\.sql|db reset/);
    const risky = wf.split('\n').filter((l) => /\$\{\{\s*(inputs|github\.event)/.test(l) && !/^\s*(if:|[A-Z_]+: )/.test(l));
    expect(risky).toEqual([]);
  });

  it('only the manual, the automatic and the backup workflow have the real secret; the tests workflow never does', () => {
    const check = read('.github/workflows/check.yml');
    expect(check).not.toMatch(/\$\{\{\s*secrets\./);
    expect(check).not.toMatch(/SUPABASE_DB_URL|--db-url|db push/);
    const withSecret = readdirSync(join(root, '.github', 'workflows'))
      .filter((f) => /secrets\.(SUPABASE_DB_URL|BACKUP_PASSPHRASE)/.test(read(`.github/workflows/${f}`)))
      .sort();
    expect(withSecret).toEqual(['backup.yml', 'db-auto-migrate.yml', 'db-migrate.yml']);
    // only these two can change the real database
    const writers = readdirSync(join(root, '.github', 'workflows')).filter((f) => /db push --yes/.test(read(`.github/workflows/${f}`))).sort();
    expect(writers).toEqual(['db-auto-migrate.yml', 'db-migrate.yml']);
  });
});

describe('automatic migrations: only from a green main push, only ordinary ones, backup first', () => {
  const wf = read('.github/workflows/db-auto-migrate.yml');
  const manual = read('.github/workflows/db-migrate.yml');
  const step = (name: string) => {
    const from = wf.indexOf(`- name: ${name}`);
    expect(from).toBeGreaterThan(0);
    const next = wf.indexOf('\n      - ', from + 5);
    return wf.slice(from, next < 0 ? undefined : next);
  };

  it('starts only when the workflow "check" has finished, never from a pull request or a branch', () => {
    const onBlock = wf.slice(wf.indexOf('\non:'), wf.indexOf('\npermissions:'));
    expect([...onBlock.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1])).toEqual(['workflow_run']);
    expect(onBlock).toMatch(/workflows: \[check\]/);
    expect(onBlock).toMatch(/types: \[completed\]/);
    expect(wf).not.toMatch(/pull_request|workflow_dispatch|schedule:|push:/);
  });

  it('needs a successful check, a push, the main branch and this very repository (no forks)', () => {
    const cond = wf.slice(wf.indexOf('    if: >-'), wf.indexOf('    runs-on'));
    expect(cond).toMatch(/workflow_run\.conclusion == 'success'/);
    expect(cond).toMatch(/workflow_run\.event == 'push'/);
    expect(cond).toMatch(/workflow_run\.head_branch == 'main'/);
    expect(cond).toMatch(/workflow_run\.head_repository\.full_name == github\.repository/);
    expect(cond.split('&&').length).toBe(4);
  });

  it('uses exactly the commit whose tests passed', () => {
    expect(wf).toMatch(/ref: \$\{\{ github\.event\.workflow_run\.head_sha \}\}/);
  });

  it('never applies two at once with the manual workflow and never cancels one that is running', () => {
    expect(wf).toMatch(/concurrency:\n {2}group: db-migrate\n {2}cancel-in-progress: false/);
    expect(manual).toMatch(/concurrency:\n {2}group: db-migrate\n {2}cancel-in-progress: false/);
    expect(wf).not.toMatch(/cancel-in-progress: true/);
  });

  it('runs the steps in the right order: pending, safety check, backup, dry-run, apply, final check', () => {
    const order = [
      'scripts/pending-migrations.sh',
      'scripts/check-migration-safety.mjs',
      'scripts/make-backup.sh',
      'upload-artifact',
      'db push --dry-run',
      'db push --yes',
    ].map((t) => wf.indexOf(t));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // the final check comes after the apply
    expect(wf.lastIndexOf('scripts/pending-migrations.sh')).toBeGreaterThan(wf.indexOf('db push --yes'));
  });

  it('checks only the migrations that are not applied yet', () => {
    expect(step('Safety check')).toMatch(/pending\.txt/);
    expect(step('Safety check')).not.toMatch(/supabase\/migrations\/\*/);
  });

  it('stops everything when a step fails: no "continue-on-error", no "if: always()" or "failure()", every later step needs success', () => {
    expect(wf).not.toMatch(/continue-on-error|if: always\(\)|failure\(\)|cancelled\(\)/);
    for (const name of ['Encrypted backup', 'Upload the backup', 'Dry-run', 'Apply', 'Check that no unapplied']) {
      expect(step(name)).toMatch(/if: steps\.pending\.outputs\.count != '0'/);
    }
  });

  it('the backup is encrypted, kept as an artifact for 90 days, and the secret is not in the artifact name', () => {
    expect(step('Encrypted backup')).toMatch(/BACKUP_PASSPHRASE: \$\{\{ secrets\.BACKUP_PASSPHRASE \}\}/);
    const up = step('Upload the backup');
    expect(up).toMatch(/path: out\/\*\.tar\.gpg/);
    expect(up).toMatch(/retention-days: 90/);
    expect(up).toMatch(/if-no-files-found: error/);
  });

  it('hides the password, uses only the pooler secret, never the account token, never the seed or a reset', () => {
    expect(wf.indexOf('mask-db-url.sh')).toBeGreaterThan(0);
    expect(wf.indexOf('mask-db-url.sh')).toBeLessThan(wf.indexOf('scripts/pending-migrations.sh'));
    expect(wf).toMatch(/--db-url "\$SUPABASE_DB_URL"/);
    expect(wf).not.toMatch(/ACCESS_TOKEN|supabase login|link --project-ref|--include-seed|seed\.sql|db reset|--include-all/);
    expect(wf).toMatch(/permissions:\n {2}contents: read/);
  });

  it('never takes text from GitHub events into a shell (only the commit hash, as an action input)', () => {
    const risky = wf.split('\n').filter((l) => /\$\{\{\s*github\.event/.test(l) && !/^\s*(if:|ref: |github\.event|[a-z_.]+ ==)/.test(l));
    expect(risky).toEqual([]);
    expect(wf).not.toMatch(/run:[^\n]*\$\{\{/);
  });

  it('the manual way stays: same manual workflow, still only workflow_dispatch', () => {
    expect(manual).toMatch(/TAIKYTI/);
    expect(manual).toMatch(/on:\n {2}workflow_dispatch:/);
  });
});

describe('hosting', () => {
  it('sends unknown addresses to index.html (single-page app) from the built dist folder', () => {
    const cfg = read('wrangler.jsonc').replace(/^\s*\/\/.*$/gm, '');
    const json = JSON.parse(cfg);
    expect(json.assets).toEqual({ directory: './dist', not_found_handling: 'single-page-application' });
    expect(json.main).toBeUndefined(); // no server code, assets only
  });
});

describe('backups of the real database', () => {
  const wf = read('.github/workflows/backup.yml');
  const script = read('scripts/backup-db.sh');
  const restore = read('scripts/restore-backup.sh');

  it('runs by hand and once a week, and only the real database secret and the passphrase are used', () => {
    expect(wf).toMatch(/workflow_dispatch:/);
    expect(wf).toMatch(/schedule:\s*\n\s*- cron: '[^']+ \* \* 1'/);
    expect(wf).toMatch(/secrets\.SUPABASE_DB_URL/);
    expect(wf).toMatch(/secrets\.BACKUP_PASSPHRASE/);
    expect(wf).not.toMatch(/ACCESS_TOKEN|supabase login|db push|db reset|restore-backup/);
  });

  it('stops on every error (pipefail) and masks the password and the address', () => {
    const runs = wf.split(/\n\s*run: \|\n/).slice(1);
    expect(runs.length).toBeGreaterThan(0);
    for (const run of runs) expect(run).toMatch(/set -euo pipefail/);
    expect(wf).toMatch(/scripts\/mask-db-url\.sh/);
    expect(wf.indexOf('mask-db-url.sh')).toBeLessThan(wf.indexOf('make-backup.sh'));
    expect(read('scripts/mask-db-url.sh')).toMatch(/::add-mask::\$url/);
    expect(read('scripts/mask-db-url.sh')).toMatch(/::add-mask::\$password/);
  });

  it('uploads only encrypted files, for 90 days, and fails when there is no file', () => {
    expect(wf).toMatch(/path: out\/\*\.tar\.gpg/);
    expect(wf).toMatch(/retention-days: 90/);
    expect(wf).toMatch(/if-no-files-found: error/);
    // the check of the file is one script, used by the real run, by backup-db.sh and by the restore test in CI
    expect(read('scripts/make-backup.sh')).toMatch(/verify-backup-file\.sh/);
    expect(script).toMatch(/verify-backup-file\.sh/);
    expect(wf).toMatch(/scripts\/make-backup\.sh/);
    expect(wf).not.toMatch(/gpg /);
    const ci = read('.github/workflows/check.yml');
    expect(ci).toMatch(/scripts\/make-backup\.sh "\$DB" \/tmp\/backup/);
    // nothing but out/*.tar.gpg is ever uploaded, and nothing is committed or pushed
    expect(wf.match(/^\s*path: .*/gm)).toEqual(['          path: out/*.tar.gpg']);
    expect(wf).not.toMatch(/git (add|commit|push)/);
  });

  it('the backup script only reads, encrypts with an authenticated cipher and proves the round trip', () => {
    expect(script).toMatch(/set -euo pipefail/);
    expect(script).not.toMatch(/\b(insert|update|delete|drop|truncate|alter|create)\b\s+(into|table|from|schema|extension)/i);
    expect(script).toMatch(/gpg .*--symmetric .*--cipher-algo AES256/s);
    expect(script).toMatch(/Round trip failed/);
    expect(script).toMatch(/\*\.tar\.gpg/);
    expect(script).toMatch(/\$\{#pass\}" -lt 20/);
  });

  it('restoring needs an explicit confirmation and an empty database, and no workflow does it except the test job', () => {
    expect(restore).toMatch(/CONFIRM_RESTORE:-\}" = "yes"/);
    expect(restore).toMatch(/not empty/);
    for (const name of ['db-migrate.yml', 'backup.yml']) expect(read(`.github/workflows/${name}`)).not.toMatch(/restore-backup/);
  });

  it('keeps dumps and encrypted backups out of git', () => {
    const ignore = read('.gitignore');
    for (const pattern of ['*.dump', '*.tar.gpg', '*.gpg']) expect(ignore).toContain(pattern);
  });
});

describe('restore is exact', () => {
  const restore = read('scripts/restore-backup.sh');
  const migration = read('supabase/migrations/20261218090000_food_model.sql');
  const check = read('.github/workflows/check.yml');

  it('puts rows back in one transaction with the restore switch, and the switch is closed to the API roles', () => {
    expect(restore).toMatch(/set local eatntrain\.restore = 'on'/);
    expect(restore).toMatch(/psql .* -1 /);
    expect(migration).toMatch(/current_user not in \('anon', 'authenticated'\)/);
  });

  it('the CI test compares every value of every table and makes one entry "old" on purpose', () => {
    expect(check).toMatch(/db-fingerprint\.sh/);
    expect(check).toMatch(/diff before\.txt after\.txt/);
    expect(check).toMatch(/disable trigger log_entries_compute_totals/);
    for (const table of ['profiles', 'targets', 'foods', 'reference_foods', 'off_foods', 'portions', 'recipes', 'recipe_items', 'log_entries', 'auth.users', 'auth.identities']) {
      expect(check).toContain(table);
    }
  });
});

describe('the tests workflow saves minutes without weakening the gates', () => {
  const check = read('.github/workflows/check.yml');
  it('only a pull request run is cancelled by a newer push; a main run has its own group (its commit) and is never cancelled', () => {
    expect(check).toMatch(/cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
    expect(check).toMatch(/group: check-\$\{\{ github\.event_name == 'pull_request' && github\.head_ref \|\| github\.sha \}\}/);
  });
  it('"only docs/" is the only reason to skip: the e2e tests and the database job, nothing else', () => {
    const skipped = check.split('\n').filter((l) => /docs_only != 'true'/.test(l));
    expect(skipped.length).toBeGreaterThanOrEqual(6);
    // npm run check and the dependency install always run
    expect(check).toMatch(/- run: npm ci\n      - run: npm run check\n/);
  });
  it('the scope job asks only the pull request; a push gets no commit range at all', () => {
    expect(check).toMatch(/scripts\/ci-scope\.sh "\$EVENT" "\$PR_BASE" "\$PR_HEAD"/);
    expect(check).not.toMatch(/github\.event\.before/);
    const script = read('scripts/ci-scope.sh');
    expect(script).toMatch(/"\$event" = "pull_request"/);
    expect(script).not.toMatch(/PUSH_/);
    expect(script).toMatch(/git diff --name-only --no-renames /);
    expect(script).not.toMatch(/git diff --name-only "/);
  });
  describe('the scope script in a real temporary git repository', () => {
    const script = join(root, 'scripts/ci-scope.sh');
    const dir = mkdtempSync(join(tmpdir(), 'scope-'));
    const git = (cmd: string) =>
      execSync(`git ${cmd}`, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const put = (f: string, text: string) => {
      mkdirSync(join(dir, dirname(f)), { recursive: true });
      writeFileSync(join(dir, f), text);
    };
    const commit = (msg: string) => {
      git('add -A');
      git(`-c user.name=t -c user.email=t@example.com commit -qm ${msg}`);
      return git('rev-parse HEAD');
    };
    let base = '';
    beforeAll(() => {
      git('init -q -b main');
      put('docs/a.md', 'a\n'.repeat(30));
      put('supabase/migrations/1.sql', 'select 1;\n'.repeat(30));
      put('src/x.ts', 'export const x = 1;\n'.repeat(30));
      base = commit('base');
    });
    afterAll(() => rmSync(dir, { recursive: true, force: true }));
    const run = (event: string, b: string, h: string) =>
      execFileSync('bash', [script, event, b, h], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const reset = () => git(`reset -q --hard ${base}`);

    it('a pull request that changes only docs/ is docs only', () => {
      put('docs/a.md', 'changed\n');
      put('docs/new/b.md', 'new\n');
      const head = commit('docs');
      expect(run('pull_request', base, head)).toBe('docs_only=true');
      reset();
    });
    it('the same docs-only change as a PUSH (main) still runs everything', () => {
      put('docs/a.md', 'changed\n');
      const head = commit('docs');
      expect(run('push', base, head)).toBe('docs_only=false');
      expect(run('push', '', head)).toBe('docs_only=false');
      reset();
    });
    it('a file moved from supabase/ or src/ into docs/ is not "only docs" (rename detection is off)', () => {
      git('mv supabase/migrations/1.sql docs/1.sql');
      const head = commit('move');
      expect(run('pull_request', base, head)).toBe('docs_only=false');
      reset();
      git('mv src/x.ts docs/x.ts');
      expect(run('pull_request', base, commit('move2'))).toBe('docs_only=false');
      reset();
    });
    it('deleting a file outside docs/ is not "only docs"', () => {
      git('rm -q src/x.ts');
      expect(run('pull_request', base, commit('del'))).toBe('docs_only=false');
      reset();
    });
    it('a mixed change (docs and code) is not "only docs"', () => {
      put('docs/a.md', 'changed\n');
      put('src/y.ts', 'export const y = 1;\n');
      expect(run('pull_request', base, commit('mixed'))).toBe('docs_only=false');
      reset();
    });
    it('a missing commit, empty values or no change at all are not "only docs"', () => {
      const head = git('rev-parse HEAD');
      expect(run('pull_request', '0'.repeat(40), head)).toBe('docs_only=false');
      expect(run('pull_request', '', head)).toBe('docs_only=false');
      expect(run('pull_request', base, '')).toBe('docs_only=false');
      expect(run('pull_request', base, head)).toBe('docs_only=false');
      expect(run('', base, head)).toBe('docs_only=false');
    });
  });
  it('the automatic migration and the function publishing still start only from a successful "check" of main', () => {
    for (const f of ['db-auto-migrate.yml', 'functions-deploy.yml']) {
      const wf = read(`.github/workflows/${f}`);
      expect(wf).toMatch(/workflow_run:\s+workflows: \[check\]/);
      expect(wf).toMatch(/workflow_run\.conclusion == 'success'/);
      expect(wf).toMatch(/head_branch == 'main'/);
    }
  });
});

describe('ready for a public repository: nothing about the real database in the logs or in public artifacts', () => {
  const wfs = readdirSync(join(root, '.github', 'workflows')).filter((f) => f.endsWith('.yml'));

  it('every workflow that has the database address hides it (and its parts) before the first command that uses it', () => {
    for (const f of wfs) {
      const text = read(`.github/workflows/${f}`);
      if (!/secrets\.SUPABASE_DB_URL/.test(text)) continue;
      const first = text.search(/\bscripts\/(install-pg-client|pending-migrations|backup-db|make-backup)\.sh|supabase db push/);
      expect({ f, hidden: text.indexOf('scripts/mask-db-url.sh') > 0 && text.indexOf('scripts/mask-db-url.sh') < first }).toEqual({ f, hidden: true });
    }
  });

  it('the function-publishing workflow hides the project id (a variable, not a secret) before it prints anything', () => {
    const text = read('.github/workflows/functions-deploy.yml');
    expect(text).toMatch(/::add-mask::\$SUPABASE_PROJECT_REF/);
    expect(text.indexOf('::add-mask::$SUPABASE_PROJECT_REF')).toBeLessThan(text.indexOf('supabase functions deploy'));
  });

  it('nothing prints the secrets or the database address (no echo / cat / env dump of them)', () => {
    for (const f of wfs) {
      const text = read(`.github/workflows/${f}`);
      expect({ f, leak: /(echo|printf|cat)[^\n]*\$\{?(SUPABASE_DB_URL|BACKUP_PASSPHRASE|SUPABASE_ACCESS_TOKEN|BACKUP_DISPATCH_TOKEN)\b/.test(text) }).toEqual({ f, leak: false });
      expect({ f, dump: /^\s*(env|printenv|set)\s*$/m.test(text) }).toEqual({ f, dump: false });
    }
  });

  it('an encrypted copy is kept as an artifact of this repository only while it is private (public: the private backup repository does it)', () => {
    const backup = read('.github/workflows/backup.yml');
    expect(backup.indexOf('scripts/refuse-public-repo.sh')).toBeGreaterThan(0);
    expect(backup.indexOf('scripts/refuse-public-repo.sh')).toBeLessThan(backup.indexOf('scripts/make-backup.sh'));
    const auto = read('.github/workflows/db-auto-migrate.yml');
    expect(auto).toMatch(/scripts\/refuse-public-repo\.sh/);
    for (const name of ['Refuse to keep a backup here', 'Encrypted backup of the real database', 'Upload the backup']) {
      const from = auto.indexOf(`- name: ${name}`);
      expect(from).toBeGreaterThan(0);
      expect(auto.slice(from, auto.indexOf('\n      - ', from + 5))).toMatch(/vars\.BACKUP_REPO == ''/);
    }
    const ask = auto.slice(auto.indexOf('- name: Backup in the private backup repository'));
    expect(ask).toMatch(/if: steps\.pending\.outputs\.count != '0' && vars\.BACKUP_REPO != ''/);
    expect(ask.slice(0, ask.indexOf('\n      - ', 5))).toMatch(/GH_TOKEN: \$\{\{ secrets\.BACKUP_DISPATCH_TOKEN \}\}/);
    // that token is only for the two places that ask the private backup repository for a copy: no other workflow has it
    expect(wfs.filter((f) => /BACKUP_DISPATCH_TOKEN/.test(read(`.github/workflows/${f}`))).sort()).toEqual(['db-auto-migrate.yml', 'db-migrate.yml']);
  });

  it('is marked "all rights reserved" and says so in the package and the README', () => {
    expect(read('LICENSE')).toMatch(/All rights reserved/);
    expect(JSON.parse(read('package.json')).license).toBe('UNLICENSED');
    expect(read('README.md')).toMatch(/LICENSE/);
  });

  it('the manual migration cannot apply in a public repository without a copy: private backup repository, or the typed word until 2027-02-28', () => {
    const wf = read('.github/workflows/db-migrate.yml');
    const gate = wf.slice(wf.indexOf('- name: A backup exists (gate)'), wf.indexOf('- name: Apply'));
    expect(wf.indexOf('- name: A backup exists (gate)')).toBeGreaterThan(wf.indexOf('- name: Dry-run'));
    expect(wf.indexOf('- name: A backup exists (gate)')).toBeLessThan(wf.indexOf('- name: Apply'));
    // same condition as the Apply step: only when TAIKYTI and the right code were given
    expect(gate).toMatch(/if: success\(\) && inputs\.confirm == 'TAIKYTI' && inputs\.code == steps\.code\.outputs\.value/);
    expect(gate).toMatch(/OWNER_BACKUP_WORD: \$\{\{ inputs\.owner_backup \}\}/);
    expect(gate).toMatch(/scripts\/manual-migration-gate\.sh/);
    expect(gate).not.toMatch(/continue-on-error/);
    // typed text never goes straight into a shell
    expect(wf.split('\n').filter((l) => /run:[^\n]*\$\{\{/.test(l))).toEqual([]);
    expect(read('scripts/manual-migration-gate.sh')).toMatch(/KOPIJA_PAS_MANE/);
    expect(read('scripts/manual-migration-gate.sh')).toMatch(/2027-02-28/);
  });
});
