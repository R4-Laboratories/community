# Owner-only governance settings safety

**Status:** Guarded read-only preflight implemented. **Automated settings writes are disabled** because the GitHub ruleset update path has no verified atomic revision precondition. This reference does not certify that any UOR Foundation repository has new enforced rules.

## Purpose

The original organization settings generator could produce a governance
ruleset without required CI contexts when historical or current pull requests
were missing checks. Under `--apply`, it could also write topics before
discovering that a required ruleset was incomplete. That behavior conflicts
with the Foundation's v2.2 required-check standard.

The generator and generated `remediation/apply-settings.sh` have **read-only preflight** and **rule compatibility** boundaries. An unconditional replacement PUT is deliberately unavailable; checking `updated_at` followed by a separate PUT is susceptible to an intervening owner change. These checks are not a substitute for a Qortara-authorized owner decision.

## Before and after

| Control | Before | Implemented behavior |
| --- | --- | --- |
| Trigger authority | Applying could be selected from a labeled PR workflow | Only explicit administrator-owned `workflow_dispatch` on trusted `main`; PRs are read-only |
| Target selection | Empty or many repositories, allowing partial application | Exactly one explicitly named repository per apply |
| Required CI discovery | An empty intersection silently removed the required status gate | A missing or unqualified CI context stops the preflight before writes |
| Check provenance | Context names not bound to a specific GitHub App | Successful check names must come from GitHub Actions app 15368 |
| Existing ruleset | Generated PUT could replace additional rules, review safeguards or bypass configuration | Active rulesets are compared and **all automated replacements refuse** pending an atomically enforced revision precondition |
| Partial changes | Topic and rename calls executed before ruleset qualification | Topic, rename and archive operations are never executed while automatic replacement is blocked; archived-repository migration remains a separate owner action |
| Stale plan | No reviewed revision requirement | Exact ruleset `updated_at` checked for preflight; this is **not** a concurrency-safe write condition |
| Verification | Warnings were not authoritative refusals | Typed refusals return nonzero, and the acceptance runner rejects skipped, cancelled or omitted mandatory test cases |

## Safe operator procedure

1. From the [Community settings workflow](https://github.com/UOR-Foundation/community/actions/workflows/apply-settings.yml),
   run a **manual dry run** against one named repository. Inspect the
   selected classification and required check contexts.
2. Read the actual repository ruleset and capture its `updated_at` revision.
   Resolve any outstanding owner decisions before approving mutation. Do not
   treat a dry-run preview as an authenticated Qortara authorization.
3. **Do not run `apply=true` expecting mutation.** It is deliberately blocked even for a well-formed approved revision because GitHub's ruleset PUT precondition has not been established. A separate reviewed owner workflow, using the GitHub settings interface or a proven additive-only protocol, must perform an authorized change. Avoid automated unarchive/rename operations until they have their own transaction and recovery plan.
4. Following any **separately authorized manual change**, independently read back the live active ruleset, required contexts, approved review policy and bypass actors. Validate normal, docs-only, source, security-sensitive, missing-check and deliberately failing-check PRs. Record that evidence in the relevant governance issue. A successful settings API response alone is not acceptance.

The script refuses **all automated ruleset writes**, including archived-repository operations. A future implementation must prove server-enforced atomic revision safety or be designed as separately reviewed, additive-only enforcement, with adversarial tests and owner approval. The preflight is not a licence to remove checks.

## Tests and limitations

`node remediation/settings-test-runner.mjs` runs the mandatory Node test cases, counts an auditable TAP receipt, and **fails** if tests are missing, skipped, cancelled or unsuccessful. The existing `apply-settings` workflow executes it on remediation PRs before any dry run. The generated shell and generator are also syntax-checked there.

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
