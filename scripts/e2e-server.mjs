// Builds the web app twice and serves both builds for the Playwright tests:
//   :8082  the real app (login required), built with a made-up Supabase address and key.
//          Nothing listens there: the tests answer its requests themselves (see e2e/fake-supabase.ts).
//   :8081  the sketch build (preview target: ribbon "BANDYMŲ APLINKA", fictional data only)
import { execSync, spawn } from 'node:child_process';

const run = (cmd, extra = {}) => execSync(cmd, { stdio: 'inherit', env: { ...process.env, ...extra } });

run('node scripts/build-web.mjs --target=production --out=dist-prod', {
  EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  EXPO_PUBLIC_SUPABASE_KEY: 'sb_publishable_e2e_made_up_key_0000000000',
  EXPO_PUBLIC_ESKIZAI: '',
});
run('node scripts/build-web.mjs --target=preview --out=dist');

const serve = (dir, port) =>
  spawn('npx', ['serve', '-s', dir, '-l', String(port)], { stdio: 'inherit', shell: process.platform === 'win32' });

const children = [serve('dist-prod', 8082), serve('dist', 8081)];
const stop = () => children.forEach((c) => c.kill());
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
process.on('exit', stop);
