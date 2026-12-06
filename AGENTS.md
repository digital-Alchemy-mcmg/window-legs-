# MARA repository instructions

Read `governance/MARA-GOV-001.md` before changing this repository. The doctrine is authoritative.

- Preserve the AI Studio baseline at commit `de7740c2ea6699207e8c9bb52514a725a04b5939` and tag `baseline/ai-studio-de7740c`.
- Integrate existing implementations; do not reconstruct functioning modules for convenience.
- Do not relocate existing `src/` files without demonstrated necessity and SXV8 authorization.
- Imported modules require a complete record under `provenance/modules/` and a contract under `contracts/`.
- New computational implementations require explicit SXV8 authorization recorded under `governance/authorizations/`.
- Producing and verification corridors must remain independent. No producer self-approval.
- Run `npm run governance`, `npm test`, `npm run lint`, and `npm run build` before proposing integration.
- Preserve failures in `receipts/failures/` when authorized; never include credentials or private candidate evidence.
- Governance, baseline, CI, and contract changes require versioned authorization and independent review.

Missing or unverifiable evidence blocks propagation. A passing automated check does not confer release authority.

