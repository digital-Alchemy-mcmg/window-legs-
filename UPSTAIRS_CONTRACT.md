# MARA Upstairs Shared Store — Hardcoded Contract


- **Canonical Store Repo:** `digital-Alchemy-mcmg/mara-upstairs-store`
- **Auth Env Var:** `MARA_UPSTAIRS_TOKEN` (runtime env only; never commit tokens)
- **Python Runtime:** `3.12.x` (stdlib only)
- **Sidecar URI & Path:** `sidecar://SC-...` -> `shared_library/sidecars/<sidecar_id>.json`
- **Handoff Paths:**
  - Leg A (`A5` / `Before Gate`) -> Leg B (`B1`): `handoff/to_seg_b/<envelope_id>.json`
  - Leg B (`B5`) -> Leg C (`C1`): `handoff/to_seg_c/<envelope_id>.json`


## Fail-Closed Rules (Mandatory for A3-001 & All Check-Ins)
1. Never emit `checked_in_shared` from local approval alone.
2. Read `MARA_UPSTAIRS_TOKEN` from `os.environ["MARA_UPSTAIRS_TOKEN"]` (Python) or `process.env.MARA_UPSTAIRS_TOKEN` (TypeScript). If missing/empty or remote write fails -> raise/surface `UPSTAIRS_DISCONNECTED` and mark shared status `UNAVAILABLE`.
3. Immediately read back the written remote object and compare SHA-256 bit-for-bit. If hashes differ -> raise/surface `READBACK_MISMATCH` and do not emit `checked_in_shared`.
