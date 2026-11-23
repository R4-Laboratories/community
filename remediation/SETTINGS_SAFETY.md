# Read-only Foundation settings safety

**Status:** Projected GitHub repository settings are **proposals only**.
The generated script and its GitHub Actions workflow cannot apply repository
settings, and no live organization control was changed by this PR.

## Why the execution path was disabled

The earlier generator could propose an active ruleset without required CI
when check discovery returned an empty set. Worse, its previous
`--apply` path could execute against a pull request label using a powerful
organization token, and ruleset PUT replacement had no verified **atomic**
revision precondition. Checking `updated_at` and writing later is
insufficient: another administrator could add a security requirement between
those operations and the script could remove that new protection.

The system therefore uses **read-only proposal and qualification** until an
owner-approved, race-safe enforcement mechanism exists. It does not imply that
Qortara approved any repository governance or that GitHub now requires the
reported contexts.

## Before and after

| Control | Previously observed behavior | Implemented boundary |
| --- | --- | --- |
| Privileged trigger | A PR label could enable owner-token mutation | PR and manual runs are read-only; no admin secret in workflow |
| Required-check discovery | Empty check results could remove the required-CI rule | Discovery is a proposal, not authority to overwrite live rules |
| Check identity | Context names could be unbound to an integration | Proposed successful checks are pinned to GitHub Actions app 15368 |
| Scope | One run could mutate multiple repositories | No mutation; a manual audit may inspect multiple repositories |
| Existing review and bypass rules | PUT might lose accepted safeguards | Read-only comparison refuses weakened or missing controls |
| Revision race | GET followed by unconditional PUT could overwrite concurrent changes | No PUT is available through the generated script |
| Archived repositories | An attempted write required unarchiving and restoration | Archived repositories remain untouched |
| Evidence and ROI | Warnings/green checks could be confused with completion | Explicit proposed versus applied status and measurable before/after record |

## Owner's safe workflow

1. Run the existing [Community settings workflow](https://github.com/UOR-Foundation/community/actions/workflows/apply-settings.yml)
   as a read-only review. PRs inspect one representative repository to limit
   unnecessary API load. Manually dispatched audits can select repositories.
2. Read the live ruleset, exact check-run identities, branch-protection
   summary, and the repository's **accepted** authority and exceptions.
   Treat missing check runs, unknown owners, conflicting branch rules and
   unexplained skips as blockers.
3. Decide an individual correction through the appropriate accountable-owner
   process. Make an explicitly authorized change in GitHub settings, not by
   running `remediation/apply-settings.sh --apply`. That command refuses with
   `BLOCKED_SETTINGS`. Never paste a generated PUT proposal into a shell
   as if it were already authorized.
4. Independently read back the **effective** resulting rules and test a
   passing PR plus failing/missing/cancelled/stale or wrong-app checks. Record
   the exact before/after ruleset identifiers, timestamps, findings and
   impact in the Foundation [change-impact template](https://github.com/UOR-Foundation/.github/blob/main/governance/CHANGE_IMPACT_TEMPLATE.md).
   Do not call the repository conformant until the actual enforcement works.

The read-only `--preflight` mode also refuses a syntactically valid repository
name with **no generated target operation**. A preflight succeeds only after
a real matching ruleset candidate has been qualified against the live source;
an empty/no-op selection is not evidence of acceptance.

## Tests and limitations

`node --test remediation/settings-safety.test.mjs` runs the adversarial
read-only guard tests. `RM-04` binds the model register, acceptance scenario,
generated `CONFORMANCE.md`, and Rust conformance test to the safety
boundary. The Rust acceptance explicitly refuses skipped or omitted tests,
not merely nonzero exit codes.

The settings workflow also syntax-checks the generator and shell script.
All changes to the generated script must originate in `remediation/project.mjs`
and pass the existing reproducibility check. There is no new persistent CI
runner; the PR-specific dry-run is deliberately narrower than a manual
organization-wide audit.

One observed comparison found a prior full-organization settings job taking
187 seconds and a later representative-repository dry-run taking 17 seconds.
This is **one non-comparable pair**, not a statistically controlled saving
or a claim about billable Actions minutes. Financial ROI is **NOT_MEASURED**.

Tracking: [Community issue #45](https://github.com/UOR-Foundation/community/issues/45),
[Foundation enforcement issue #28](https://github.com/UOR-Foundation/.github/issues/28)
and [Foundation umbrella #19](https://github.com/UOR-Foundation/.github/issues/19).
