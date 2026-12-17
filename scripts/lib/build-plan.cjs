// Decides how the web app is built and what must not end up in the built files.
// Plain CommonJS so both scripts/build-web.mjs and the Jest tests can use it.
// The key/address rules mirror src/config/app-mode.ts (a test keeps the two in step).

const URL_NAME = 'EXPO_PUBLIC_SUPABASE_URL';
const KEY_NAME = 'EXPO_PUBLIC_SUPABASE_KEY';

function jwtRole(token) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const role = JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')).role;
    return typeof role === 'string' ? role : null;
  } catch {
    return null;
  }
}

/** Returns a list of readable problems with the Supabase address and key (empty list = fine). */
function checkLiveEnv(env) {
  const problems = [];
  const rawUrl = (env[URL_NAME] || '').trim();
  if (!rawUrl) problems.push(`${URL_NAME}: trūksta`);
  else {
    try {
      const u = new URL(rawUrl);
      const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
      const ok = (u.protocol === 'https:' || (u.protocol === 'http:' && local)) && u.pathname === '/' && !u.search && !u.hash && !u.username;
      if (!ok) problems.push(`${URL_NAME}: netinkama reikšmė (reikia tik https adreso be kelio)`);
    } catch {
      problems.push(`${URL_NAME}: netinkama reikšmė`);
    }
  }
  const key = (env[KEY_NAME] || '').trim();
  if (!key) problems.push(`${KEY_NAME}: trūksta`);
  else if (key.startsWith('sb_secret_') || jwtRole(key) === 'service_role') problems.push(`${KEY_NAME}: čia yra SLAPTAS raktas, jo programoje būti negali`);
  else if (!(key.startsWith('sb_publishable_') || jwtRole(key) === 'anon')) problems.push(`${KEY_NAME}: netinkama reikšmė (reikia publishable rakto)`);
  return problems;
}

/**
 * @param {{ argv: string[], env: Record<string, string | undefined> }} input
 * @returns {{ target: 'production' | 'preview' | null, overrides: Record<string,string>, errors: string[] }}
 */
function planBuild({ argv, env }) {
  const flag = argv.find((a) => a.startsWith('--target='));
  let target = flag ? flag.slice('--target='.length) : null;
  // On Cloudflare the branch decides, whatever the command asks for: a branch other than main
  // never gets a real build (no real address, no key), even with --target=production.
  const branch = (env.WORKERS_CI_BRANCH || '').trim();
  if (branch) target = branch === 'main' ? target || 'production' : 'preview';
  if (target !== 'production' && target !== 'preview') {
    return { target: null, overrides: {}, errors: ['Nurodyk --target=production arba --target=preview (Cloudflare pasirenka pagal šaką).'] };
  }

  if (target === 'preview') {
    // Preview versions are sketches only: no real address, no key, never.
    return {
      target,
      overrides: { EXPO_PUBLIC_ESKIZAI: '1', [URL_NAME]: '', [KEY_NAME]: '' },
      errors: [],
    };
  }

  const errors = checkLiveEnv(env);
  if (env.EXPO_PUBLIC_ESKIZAI) errors.push('EXPO_PUBLIC_ESKIZAI: tikroje versijoje turi būti tuščias');
  return { target, overrides: { EXPO_PUBLIC_ESKIZAI: '' }, errors };
}

const SECRET_NAME = /SECRET|SERVICE_ROLE|PASSWORD|DB_URL|TOKEN|PRIVATE/i;

/** Values of environment variables that look like secrets (they must never be inside the built files). */
function secretValues(env) {
  return Object.entries(env)
    .filter(([name, value]) => SECRET_NAME.test(name) && typeof value === 'string' && value.length >= 8)
    .map(([name, value]) => ({ name, value }));
}

/**
 * @param {{ path: string, text: string }[]} files built files
 * @param {{ name: string, value: string }[]} forbidden values that must not appear
 * @returns {string[]} one line per leak
 */
function findLeaks(files, forbidden) {
  const leaks = [];
  for (const { name, value } of forbidden) {
    for (const f of files) if (f.text.includes(value)) leaks.push(`${f.path}: rasta kintamojo ${name} reikšmė`);
  }
  return leaks;
}

module.exports = { planBuild, checkLiveEnv, secretValues, findLeaks, URL_NAME, KEY_NAME };
