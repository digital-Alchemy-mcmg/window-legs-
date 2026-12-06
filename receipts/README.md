# Receipts

Receipts are attributable evidence, not authority. Maintenance receipts follow `inspection.schema.json`. PASS requires every applicable check; missing evidence produces BLOCKED, and violations produce FAIL.

The six-hour GitHub Actions inspection uploads a 90-day artifact and appends the same JSON receipt to the persistent `MARA custodial inspection ledger` issue. The schedule is registered by `.github/workflows/custodial-inspection.yml`, but GitHub activates scheduled workflows only from the default branch; it remains inactive until independently reviewed and merged.

