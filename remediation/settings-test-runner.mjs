#!/usr/bin/env node
/**
 * Fail-closed receipt for the RM-04 Node safety suite.
 * Node's test process can exit successfully when every test is skipped.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REQUIRED_CASES = 11;

export function assessTap(tap, minimum = REQUIRED_CASES) {
  const names = ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo'];
  const values = new Map();
  for (const line of tap.split(/\r?\n/)) {
    const match = /^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$/.exec(line);
    if (!match) continue;
    if (values.has(match[1])) throw new Error('BLOCKED_SETTINGS: duplicate TAP receipt ' + match[1]);
    values.set(match[1], Number(match[2]));
  }
  if (names.some(name => !values.has(name)))
    throw new Error('BLOCKED_SETTINGS: incomplete mandatory safety-test receipt');
  const result = Object.fromEntries(values);
  if (result.tests < minimum || result.pass !== result.tests ||
      result.fail !== 0 || result.cancelled !== 0 ||
      result.skipped !== 0 || result.todo !== 0) {
    throw new Error('BLOCKED_SETTINGS: mandatory safety tests missing, skipped, cancelled or failed: ' +
      JSON.stringify(result));
  }
  return result;
}

export function run() {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const result = spawnSync(process.execPath,
    ['--test', '--test-reporter=tap', 'remediation/settings-safety.test.mjs'],
    { cwd: root, encoding: 'utf8', timeout: 120_000, maxBuffer: 2_000_000 });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error || result.status !== 0) {
    throw new Error('BLOCKED_SETTINGS: mandatory safety-test process failed: ' +
      (result.error?.message ?? String(result.status)));
  }
  const receipt = assessTap(result.stdout);
  process.stdout.write('RM-04 mandatory cases passed: ' + receipt.pass + '\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { run(); }
  catch (error) { process.stderr.write(error.message + '\n'); process.exitCode = 1; }
}
