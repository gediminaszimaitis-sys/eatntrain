// Builds the web app twice and serves both builds for the Playwright tests:
//   :8082  production build (sketch-state switch OFF)
//   :8081  sketch build (EXPO_PUBLIC_ESKIZAI=1)
import { execSync, spawn } from 'node:child_process';

const run = (cmd, extra = {}) =>
  execSync(cmd, { stdio: 'inherit', env: { ...process.env, ...extra } });

run('npx expo export --platform web --output-dir dist-prod', { EXPO_PUBLIC_ESKIZAI: '' });
run('npx expo export --platform web --output-dir dist', { EXPO_PUBLIC_ESKIZAI: '1' });

const serve = (dir, port) =>
  spawn('npx', ['serve', '-s', dir, '-l', String(port)], { stdio: 'inherit', shell: process.platform === 'win32' });

const children = [serve('dist-prod', 8082), serve('dist', 8081)];
const stop = () => children.forEach((c) => c.kill());
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
process.on('exit', stop);
