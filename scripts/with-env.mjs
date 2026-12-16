// Cross-platform "set env vars and run a command": node scripts/with-env.mjs NAME=value ... -- command args
import { spawn } from 'node:child_process';

const sep = process.argv.indexOf('--');
const vars = process.argv.slice(2, sep);
const [cmd, ...args] = process.argv.slice(sep + 1);
const env = { ...process.env };
for (const v of vars) {
  const i = v.indexOf('=');
  env[v.slice(0, i)] = v.slice(i + 1);
}
const child = spawn(cmd, args, { stdio: 'inherit', env, shell: process.platform === 'win32' });
child.on('exit', (code) => process.exit(code ?? 1));
