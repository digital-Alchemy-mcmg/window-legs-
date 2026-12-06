# Independent verification procedure

The producer must not approve or merge pull request [#2](https://github.com/digital-Alchemy-mcmg/window-legs-/pull/2). Verification evidence belongs on tracking issue [#1](https://github.com/digital-Alchemy-mcmg/window-legs-/issues/1), which remains open until all requirements are independently verified.

## Verify the preserved interface

1. Confirm `baseline/ai-studio-de7740c^{}` resolves to `de7740c2ea6699207e8c9bb52514a725a04b5939`.
2. Recompute every baseline file hash in `provenance/baseline/de7740c2.manifest.json` from that Git object.
3. Confirm the PR contains no changes under `src/` and no imported computational modules.

## Verify recovery

1. Download `provenance/baseline/archive/window-legs-de7740c2-baseline.tar.gz` from private tag `archive/mara-baseline-de7740c`.
2. Confirm SHA-256 `341c551ed3d08ceffab8ca796863796d6a6fb68d83036164310d315c96a940a8`.
3. Extract into an empty directory and compare its inventory with the baseline commit.

## Verify executable governance

Run `npm ci` and `npm run verify`. Confirm baseline integrity, structure, provenance, secret scanning, type validation, all workflow-engine tests, and production build pass. Inspect the low-severity esbuild advisory recorded in the maintenance receipt independently.

## Verify hosted controls

Confirm `main` and both baseline/archive tags prohibit force pushes and deletion; `main` requires pull requests, one non-author review, CODEOWNERS, conversation resolution, linear history, and successful `governance` and `inspect` checks; administrators cannot bypass; Actions cannot approve pull requests. These controls are currently blocked by the restrictions recorded in `governance/hosted-controls.json` and must not be inferred from configuration files alone.

## Verify custody

Confirm workflow `custodial-inspection` contains cron `17 */6 * * *`, the pull-request execution [47661380606](https://github.com/digital-Alchemy-mcmg/window-legs-/actions/runs/47661380606) passed, its artifact exists, and its persistent receipt appears in [ledger comment 7459074702](https://github.com/digital-Alchemy-mcmg/window-legs-/issues/3#issuecomment-7459074702). GitHub activates cron schedules only from the default branch, so recurring execution cannot be verified before an independently authorized merge.

Post evidence, identity, conflicts, and disposition to issue #1. Do not close it or approve the PR if any required protection or recurring execution remains unverified.

