import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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

  it('never mentions the account-wide access token', () => {
    expect(files.filter((f) => /SUPABASE_ACCESS_TOKEN/.test(readFileSync(join(root, f), 'utf8')) && f !== 'docs/SPRENDIMAI.md')).toEqual([]);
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
    expect(wf).toMatch(/if: inputs\.confirm == 'TAIKYTI' && inputs\.code == steps\.code\.outputs\.value/);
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

  it('is the only workflow with the real secret, and no other workflow can touch the real database', () => {
    const check = read('.github/workflows/check.yml');
    expect(check).not.toMatch(/\$\{\{\s*secrets\./);
    expect(check).not.toMatch(/SUPABASE_DB_URL|--db-url|db push/);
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
