# Owner-only governance settings safety

**Status:** Implemented as a guarded execution path. This reference does not
certify that any UOR Foundation repository has new enforced rules.

## Purpose

The original organization settings generator could produce a governance
ruleset without required CI contexts when historical or current pull requests
were missing checks. Under `--apply`, it could also write topics before
discovering that a required ruleset was incomplete. That behavior conflicts
with the Foundation's v2.2 required-check standard.

The generator and the generated `remediation/apply-settings.sh` now have
separate **preflight**, **rule compatibility**, and **commit** boundaries.
They are not a substitute for a Qortara-authorized owner decision.

## Before and after

| Control | Before | Implemented behavior |
| --- | --- | --- |
| Trigger authority | Applying could be selected from a labeled PR workflow | Only explicit administrator-owned `workflow_dispatch` on trusted `main`; PRs are read-only |
| Target selection | Empty or many repositories, allowing partial application | Exactly one explicitly named repository per apply |
| Required CI discovery | An empty intersection silently removed the required status gate | A missing or unqualified CI context stops the preflight before writes |
| Check provenance | Context names not bound to a specific GitHub App | Successful check names must come from GitHub Actions app 15368 |
| Existing ruleset | Generated PUT could replace additional rules, review safeguards or bypass configuration | Existing active rulesets are read and compared; missing or weaker controls refuse |
| Partial changes | Topic and rename calls executed before ruleset qualification | Topic, rename and archive calls are deferred until a qualified ruleset write succeeds |
| Stale plan | No reviewed revision requirement | Exact current ruleset `updated_at` required |
| Verification | Warnings were not authoritative refusals | Blocking conditions return nonzero with typed diagnostics |

## Safe operator procedure

1. From the [Community settings workflow](https://github.com/UOR-Foundation/community/actions/workflows/apply-settings.yml),
   run a **manual dry run** against one named repository. Inspect the
   selected classification and required check contexts.
2. Read the actual repository ruleset and capture its `updated_at` revision.
   Resolve any outstanding owner decisions before approving mutation. Do not
   treat a dry-run preview as an authenticated Qortara authorization.
3. Only an organization owner with a narrowly scoped `ORG_ADMIN_TOKEN`
   may dispatch from `main` with `apply=true`, one repository name and the
   **exact** reviewed revision. The script refuses unknown, stale, empty or
   weaker plans before writing.
4. Independently read back the final active ruleset, required context names,
   approved review policy and bypass actors. Validate normal, docs-only,
   source, security-sensitive, missing-check and deliberately failing-check
   pull requests. The operator records evidence in the relevant governance
   issue. A successful settings API response is not a passing acceptance test.

The updated script intentionally refuses attempts to modify an existing
ruleset with different protections or create a new ruleset without an
approved migration path. This is a conservative safety boundary, not a
licence to remove checks until a plan happens to pass.

## Tests and limitations

`node --test remediation/settings-safety.test.mjs` runs locally without
live API writes. The existing `apply-settings` workflow executes it on
remediation pull requests before its dry run. The generated shell and
generator are also syntax-checked there.

This change has **not** modified live branch protection. It does not
demonstrate that all Foundation-required status contexts now execute,
that Qortara accepted a decision, or that CI budgets improved.

For measurable value, record the previous and post-change status coverage,
blocked or falsely qualified merges, runner minutes, qualification latency
and owner intervention time in the Foundation
[change-impact template](https://github.com/UOR-Foundation/.github/blob/main/governance/CHANGE_IMPACT_TEMPLATE.md).
Until comparable evidence exists, ROI is **NOT_MEASURED**.

See [community issue #45](https://github.com/UOR-Foundation/community/issues/45)
and [Foundation-wide CI enforcement issue #28](https://github.com/UOR-Foundation/.github/issues/28).
