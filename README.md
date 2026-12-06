# MARA integration repository

This repository contains the preserved fifteen-chamber MARA interface and the governed frame for integrating existing computational modules.

## Local verification

```sh
npm ci
npm run verify
```

Read `AGENTS.md` and `governance/MARA-GOV-001.md` before making changes. Imported computation belongs in `modules/` with provenance in `provenance/modules/` and explicit contracts in `contracts/`. A successful build or test run does not constitute independent verification or production release authority.

The imported AI Studio baseline is commit `de7740c2ea6699207e8c9bb52514a725a04b5939`, referenced by `baseline/ai-studio-de7740c`. Recovery and hashes are documented under `provenance/baseline/`.

