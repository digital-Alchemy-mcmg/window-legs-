# MARA — Repository Governance Doctrine

**Document ID:** MARA-GOV-001  
**Version:** 1.0  
**Authority:** SXV8  
**Custodian:** Codex  
**Repository:** digital-Alchemy-mcmg/window-legs-  
**Applicability:** All MARA engineering agents, integrations and deployments.

MARA is assembled through preservation, reconciliation, and integration of existing engineering work. No agent may reconstruct an existing functioning component merely because reconstruction is easier. The repository is the authoritative engineering source of record; custody does not confer architectural authority.

## Baseline

The imported AI Studio interface is preserved at commit `de7740c2ea6699207e8c9bb52514a725a04b5939`, protected local tag `baseline/ai-studio-de7740c`, manifest `provenance/baseline/de7740c2.manifest.json`, and recoverable package documented by `provenance/baseline/RECOVERY.md`. It must remain independently recoverable.

## Authority

| Authority | Responsibility |
|---|---|
| SXV8 | Architecture, rulings, and release authorization |
| Codex | Repository custody, maintenance, and authorized engineering |
| AntiGravity | Authorized engineering and module extraction |
| Independent verifier | Evidence-based verification |
| CI/CD | Deterministic enforcement |
| Deployment platforms | Execution and hosting |

No producing agent may approve its own work.

## Construction and organization

The existing fifteen-chamber interface is the integration frame. Retrieve computational modules from existing implementations before proposing new construction. Each transplant records repository and commit, original paths and hashes, dependencies, runtime, input/output contracts, tests, receipts, destination chamber, and integration modifications. Adapters must not silently change imported behavior. New computation requires explicit SXV8 authorization.

Governing locations are `src/`, `modules/`, `contracts/`, `tests/`, `governance/`, `provenance/`, `receipts/`, `deployment/`, and `.github/workflows/`. Existing source files are not relocated without demonstrated necessity.

## Branch and admission governance

`main` is the approved integration state. Individually attributable branches enter through pull requests. Direct pushes, force pushes, destructive history rewriting, deletion of protected references, self-approval, merge without verification, and unrecorded exceptions are prohibited. Pull requests identify assignment, chambers, provenance, contracts, and verification.

Missing, contradictory, or unverifiable provenance blocks admission. Source URLs alone are insufficient. No silent reconstruction, correction, or substitution is allowed.

## Fail-closed CI and FADA

Applicable checks cover baseline integrity, structure, dependency installation, compilation/type validation, unit and integration tests, contract compatibility, module provenance, operator controls, architectural authorization, secret exposure, portable startup, and independent verification. Missing checks are not passes. Synthetic execution is labeled synthetic and never represented as actual computation.

Producing and verification corridors remain independent. Failures are classified, routed, and preserved as regression evidence. Cross-corridor contamination, silent repair, and uncontrolled recovery loops are prohibited. Insufficient evidence blocks propagation. This repository enforces the established FADA specification and does not invent a substitute.

## Portability and deployment

Maintain pinned dependencies, environment templates, startup configuration, and recoverable packages. No critical computation may depend exclusively on a construction or hosting platform. Credentials and private evidence never enter source control.

Deployment sequence: component integration; independent verification; reproducible packaging; Replit acceptance; Google Cloud runtime verification; Vercel interface deployment; SXV8-authorized production release. One environment never waives another.

## Custody, receipts, and amendment

Recurring inspections cover baseline recovery, branch protection, unauthorized changes, architecture drift, dependencies/security, provenance, CI, failures, receipts, and distribution recovery. Maintenance may identify defects and restore explicitly authorized controls, but may not authorize architecture, rewrite computation, bypass verification, or release production.

Inspection receipts contain a unique ID, UTC timestamp, commit, checks, evidence, violations, actions, blockers, and required operator acknowledgment. Dispositions are PASS, FAIL, or BLOCKED; a missing check cannot yield PASS.

Governance changes require explicit SXV8 authorization and a versioned amendment. Protect doctrine, baseline references, and workflows. If platform enforcement is unavailable, record the limitation and block the dependent operation. No agent may weaken enforcement to obtain a pass.

