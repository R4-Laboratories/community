import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSettingsPlan, verifyPostWrite, main } from './settings-safety.mjs';
import { assessTap } from './settings-test-runner.mjs';

const old = () => ({
  id: 7, name: 'governance-6.2-t3', source_type: 'Repository',
  source: 'UOR-Foundation/.github', target: 'branch', enforcement: 'active',
  updated_at: 'revision-v1',
  conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
  bypass_actors: [{ actor_type: 'OrganizationAdmin', actor_id: null, bypass_mode: 'always' }],
  rules: [
    { type: 'pull_request', parameters: {
      required_approving_review_count: 0,
      require_code_owner_review: false,
      require_extra_approval_for_unattributed_changes: true,
    } },
    { type: 'non_fast_forward' },
  ],
});
const candidate = () => {
  const a = old();
  a.bypass_actors[0].actor_id = 1;
  a.rules.push({ type: 'required_status_checks', parameters: {
    strict_required_status_checks_policy: false,
    required_status_checks: [{ context: 'lint / markdown', integration_id: 15368 }],
  } });
  return a;
};
const check = (newRule, prior = old(), rev = 'revision-v1') =>
  validateSettingsPlan(newRule, prior, 'governance-6.2-t3', rev);

test('accepts additive required Actions check and preserves existing policy', () => {
  const x = check(candidate());
  assert.deepEqual(x.requiredContexts, ['lint / markdown']);
  assert.equal(x.noRuleRemoved, true);
});
test('rejects absent and wrong-app contexts', () => {
  const a = candidate();
  a.rules.pop();
  assert.throws(() => check(a), /BLOCKED_SETTINGS/);
  const b = candidate();
  b.rules.at(-1).parameters.required_status_checks = [];
  assert.throws(() => check(b), /BLOCKED_SETTINGS/);
  const c = candidate();
  c.rules.at(-1).parameters.required_status_checks[0].integration_id = 22;
  assert.throws(() => check(c), /BLOCKED_SETTINGS/);
});
test('rejects unapproved changes in reviewer and bypass controls', () => {
  const a = candidate(); a.rules[0].parameters.require_extra_approval_for_unattributed_changes = false;
  assert.throws(() => check(a), /PR safeguard/);
  const b = candidate(); b.bypass_actors.push({
    actor_type: 'Integration', actor_id: 15368, bypass_mode: 'always',
  });
  assert.throws(() => check(b), /bypass/);
});
test('rejects removed security rules and weakened strict checks', () => {
  const a = old();
  a.rules.push({ type: 'deletion' });
  assert.throws(() => check(candidate(), a), /remove existing rule/);
  const b = candidate();
  const prior = old();
  prior.rules.push({ type: 'required_status_checks', parameters: {
    strict_required_status_checks_policy: true,
    required_status_checks: [{ context: 'security', integration_id: 15368 }],
  } });
  assert.throws(() => check(b, prior), /freshness/);
});
test('rejects stale revisions, missing existing ruleset and disabled enforcement', () => {
  assert.throws(() => check(candidate(), old(), 'obsolete'), /revision/);
  assert.throws(() => check(candidate(), null), /missing/);
  const a = candidate(); a.enforcement = 'disabled';
  assert.throws(() => check(a), /enforcement/);
});

test('rejects dropped merge restrictions and unknown future PR safeguards', () => {
  const a = old();
  a.rules[0].parameters.allowed_merge_methods = ['squash'];
  assert.throws(() => check(candidate(), a), /merge methods/);
  const b = old();
  b.rules[0].parameters.require_future_security_control = true;
  assert.throws(() => check(candidate(), b), /PR safeguard/);
});
test('post-write readback confirms tightened conditions and required Actions check', () => {
  const actual = candidate();
  actual.updated_at = 'revision-v2';
  actual.bypass_actors[0].actor_id = null;
  assert.equal(verifyPostWrite(candidate(), actual), true);
  const a = candidate();
  a.updated_at = 'revision-v2';
  a.rules.pop();
  assert.throws(() => verifyPostWrite(candidate(), a), /required CI contexts/);
  const b = candidate();
  b.updated_at = 'revision-v2';
  b.bypass_actors.push({ actor_type: 'Integration', actor_id: 15368, bypass_mode: 'always' });
  assert.throws(() => verifyPostWrite(candidate(), b), /bypass/);
});

test('requires live unambiguous ruleset evidence', () => {
  const a = candidate();
  assert.throws(() => main(
    ['--repo', '.github', '--name', 'governance-6.2-t3', '--expected-revision', 'revision-v1'],
    () => [], JSON.stringify(a),
  ), /credential|exactly one/);
});
test('no privileged writes when the prior merged PRs provide zero checks', () => {
  if (process.platform === 'win32') return;
  const dir = mkdtempSync(join(tmpdir(), 'uor-settings-safety-'));
  try {
    const gh = join(dir, 'gh');
    const calls = join(dir, 'calls.txt');
    writeFileSync(calls, '');
    writeFileSync(gh, [
      '#!/usr/bin/env node',
      "const fs = require('node:fs');",
      "fs.appendFileSync(process.env.MOCK_CALLS, process.argv.slice(2).join(' ') + '\\n');",
      "if (process.argv.includes('-X') || process.argv.some(x => x === '-f' || x === '-F')) process.exit(70);",
      "process.stdout.write('');",
      '',
    ].join('\n'));
    chmodSync(gh, 0o755);
    const script = fileURLToPath(new URL('./apply-settings.sh', import.meta.url));
    const result = spawnSync('bash', [script, '--apply', '.github'], {
      encoding: 'utf8', cwd: fileURLToPath(new URL('../', import.meta.url)),
      env: {
        ...process.env,
        PATH: dir + delimiter + process.env.PATH,
        GH_TOKEN: 'test-read-and-write',
        EXPECTED_RULESET_UPDATED_AT: 'revision-v1',
        MOCK_CALLS: calls,
      },
      timeout: 12000,
    });
    assert.notEqual(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stderr, /BLOCKED_SETTINGS/);
    assert.doesNotMatch(readFileSync(calls, 'utf8'), / -X |topics|PATCH|PUT|POST/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('RM-04 receipt rejects skipped, cancelled, failed and omitted cases', () => {
  const summary = ({ tests = 11, pass = 11, fail = 0, cancelled = 0, skipped = 0, todo = 0 } = {}) =>
    [`1..${tests}`, `# tests ${tests}`, `# pass ${pass}`, `# fail ${fail}`,
      `# cancelled ${cancelled}`, `# skipped ${skipped}`, `# todo ${todo}`].join('\n');
  assert.equal(assessTap(summary()).pass, 11);
  assert.throws(() => assessTap(summary({ tests: 10, pass: 10 })), /mandatory/);
  assert.throws(() => assessTap(summary({ pass: 10, skipped: 1 })), /skipped/);
  assert.throws(() => assessTap(summary({ pass: 10, cancelled: 1 })), /cancelled/);
  assert.throws(() => assessTap(summary({ pass: 10, fail: 1 })), /failed/);
  assert.throws(() => assessTap('# tests 11\n# pass 11'), /incomplete/);
});

test('generated owner workflow refuses unguarded ruleset replacement and archive mutations', () => {
  const script = readFileSync(fileURLToPath(new URL('./apply-settings.sh', import.meta.url)), 'utf8');
  assert.match(script, /BLOCKED_SETTINGS: no verified atomic ruleset update/);
  assert.doesNotMatch(script, /gh api -X PUT "repos\/UOR-Foundation\/\$1\/rulesets\/\$id"/);
  assert.match(script, /if \[ "\$apply" = 1 \]; then\s+echo "BLOCKED_SETTINGS: no verified atomic ruleset update/);
  // Archived repository changes are queued through call(), never directly applied.
  assert.match(script, /call -X PATCH repos\/UOR-Foundation\/5-Levels-of-UOR -F archived=false/);
  assert.match(script, /if \[ "\$apply" = 1 \]; then\s+\[ -e "\$work\/ruleset-written" \]/);
});
