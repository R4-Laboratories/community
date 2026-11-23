#!/usr/bin/env node
/**
 * Fail-closed safety boundary for the generated owner-only settings script.
 * This is not an authorization decision or a substitute for review of the plan.
 * No API writes are made by this module.
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const fail = (reason) => { throw new Error('BLOCKED_SETTINGS: ' + reason); };
const equivalentActor = (a) => [
  a.actor_type,
  a.actor_type === 'OrganizationAdmin' && [null, 1].includes(a.actor_id) ? 1 : a.actor_id,
  a.bypass_mode,
].join(':');
const canonical = (value) => Array.isArray(value)
  ? value.map(canonical)
  : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]))
    : value;
const same = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const trueFlags = [
  'dismiss_stale_reviews_on_push',
  'require_code_owner_review',
  'require_last_push_approval',
  'required_review_thread_resolution',
  'require_extra_approval_for_unattributed_changes',
];

export function validateSettingsPlan(candidate, existing, name, expectedRevision) {
  if (!/^governance-6\.2-t[1-4]$/.test(name) || candidate?.name !== name ||
      candidate?.target !== 'branch' || candidate?.enforcement !== 'active' ||
      !same(candidate.conditions, { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } })) {
    fail('unexpected branch, scope, name, or disabled enforcement');
  }
  const checks = candidate.rules?.filter(r => r.type === 'required_status_checks') ?? [];
  const needsChecks = name !== 'governance-6.2-t4';
  if (needsChecks && (checks.length !== 1 ||
      !Array.isArray(checks[0].parameters?.required_status_checks) ||
      checks[0].parameters.required_status_checks.length === 0)) {
    fail('required CI contexts were not qualified; refusing any repository mutations');
  }
  if (checks.length > 1) fail('multiple status rules have ambiguous enforcement');
  for (const gate of checks.flatMap(x => x.parameters.required_status_checks ?? [])) {
    if (typeof gate.context !== 'string' || !gate.context.trim() ||
        gate.context.includes('<each job') || gate.integration_id !== 15368) {
      fail('context missing, placeholder, or not bound to GitHub Actions app 15368');
    }
  }

  if (!existing || existing.id == null) fail('live ruleset is missing; creation requires independent owner-reviewed workflow');
  if (existing.source_type !== 'Repository' || existing.target !== candidate.target ||
      existing.enforcement !== 'active' || existing.name !== candidate.name ||
      !same(existing.conditions, candidate.conditions)) {
    fail('live target, branch conditions, or enforcement differs from candidate');
  }
  if (!expectedRevision || existing.updated_at !== expectedRevision)
    fail('live ruleset revision does not match the accepted preflight revision');
  if (!Array.isArray(existing.rules) || !Array.isArray(candidate.rules))
    fail('cannot inspect existing and proposed rule sets');
  for (const prior of existing.rules) {
    const next = candidate.rules.find(x => x.type === prior.type);
    if (!next) fail('would remove existing rule ' + prior.type);
    if (prior.type === 'required_status_checks') {
      const old = prior.parameters ?? {};
      const now = next.parameters ?? {};
      if (old.strict_required_status_checks_policy === true &&
          now.strict_required_status_checks_policy !== true) {
        fail('would weaken required check freshness');
      }
      for (const context of old.required_status_checks ?? []) {
        if (!(now.required_status_checks ?? []).some(x => x.context === context.context &&
            (context.integration_id == null || x.integration_id === context.integration_id))) {
          fail('would remove required context ' + context.context);
        }
      }
    } else if (prior.type === 'pull_request') {
      const old = prior.parameters ?? {};
      const now = next.parameters ?? {};
      if ((now.required_approving_review_count ?? 0) < (old.required_approving_review_count ?? 0))
        fail('would reduce accepted approval count');
      for (const flag of trueFlags) {
        if (old[flag] === true && now[flag] !== true)
          fail('would drop existing PR safeguard ' + flag);
      }
      if (Array.isArray(old.allowed_merge_methods) && old.allowed_merge_methods.length &&
          (!Array.isArray(now.allowed_merge_methods) ||
           now.allowed_merge_methods.length === 0 ||
           now.allowed_merge_methods.some(x => !old.allowed_merge_methods.includes(x)))) {
        fail('would expand or erase restricted merge methods');
      }
      for (const [key, value] of Object.entries(old)) {
        if (value === true && now[key] !== true)
          fail('would drop existing PR safeguard ' + key);
        if (key === 'allowed_merge_methods' || key === 'required_reviewers') continue;
        if (Array.isArray(value) && value.length && !same(value, now[key]))
          fail('would change existing PR list ' + key);
        if (value && typeof value === 'object' && value.enabled === true &&
            now[key]?.enabled !== true)
          fail('would disable PR policy ' + key);
      }
      if (old.required_reviewers?.length && JSON.stringify(old.required_reviewers) !==
          JSON.stringify(now.required_reviewers)) {
        fail('would change accepted required reviewers');
      }
    } else if (JSON.stringify(prior.parameters ?? {}) !== JSON.stringify(next.parameters ?? {})) {
      fail('would alter existing rule parameters for ' + prior.type);
    }
  }
  const oldBypass = (existing.bypass_actors ?? []).map(equivalentActor).sort();
  const newBypass = (candidate.bypass_actors ?? []).map(equivalentActor).sort();
  if (JSON.stringify(oldBypass) !== JSON.stringify(newBypass)) {
    fail('would modify existing bypass actor scope');
  }
  return { rulesetId: existing.id, updatedAt: existing.updated_at,
    requiredContexts: checks.flatMap(x => x.parameters.required_status_checks.map(y => y.context)),
    unchangedBypasses: true, noRuleRemoved: true };
}

export function verifyPostWrite(candidate, actual) {
  if (!actual || actual.id == null || !actual.updated_at)
    fail('readback unavailable after a settings write');
  const asExisting = { ...candidate, id: actual.id,
    source_type: 'Repository', updated_at: actual.updated_at };
  validateSettingsPlan(actual, asExisting, candidate.name, actual.updated_at);
  return true;
}

function api(path, token) {
  return JSON.parse(execFileSync('gh', ['api', path], {
    encoding: 'utf8', timeout: 30_000, maxBuffer: 2_000_000,
    env: { ...process.env, GH_TOKEN: token },
  }));
}

export function main(argv, readApi = api, stdin = readFileSync(0, 'utf8')) {
  const postWrite = argv[0] === '--verify-post';
  const args = postWrite ? argv.slice(1) : argv;
  if (args.length !== 6 || args[0] !== '--repo' || args[2] !== '--name' ||
      args[4] !== '--expected-revision') fail('unexpected command arguments');
  const [_, repo, __, name, ___, revision] = args;
  if (!/^([A-Za-z0-9][A-Za-z0-9._-]*|\.github)$/.test(repo) ||
      !/^governance-6\.2-t[1-4]$/.test(name)) fail('invalid repository or ruleset name');
  const token = process.env.CHECKS_TOKEN || process.env.GH_TOKEN;
  if (!token) fail('GitHub API read credential unavailable');
  const candidate = JSON.parse(stdin);
  const list = readApi('repos/UOR-Foundation/' + repo + '/rulesets', token);
  if (!Array.isArray(list)) fail('ruleset lookup failed');
  const matches = list.filter(x => x.name === name);
  if (matches.length !== 1) fail('expected exactly one existing named ruleset');
  const current = readApi('repos/UOR-Foundation/' + repo + '/rulesets/' + matches[0].id, token);
  const result = postWrite
    ? verifyPostWrite(candidate, current)
    : validateSettingsPlan(candidate, current, name, revision);
  process.stdout.write(JSON.stringify(result) + '\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); }
  catch (error) { process.stderr.write(error.message + '\n'); process.exitCode = 1; }
}
