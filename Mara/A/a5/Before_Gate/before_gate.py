"""MARA Leg A — Before Gate & Segment B Hand-off (A5 -> Before Gate -> B1).

Verifies A4 submission, A5 disposition, A5 envelope, and active 30-day sidecar_url;
supports operator job-selection gate (SELECT_FOR_B | EXCLUDE | HOLD) emitting
SEALED_A_ENVELOPE.json with exact UTF-8 original_content_sha256 for Leg B B1.
Pure Python 3.12 stdlib only.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
import tempfile
from typing import Any

_PARENT = str(Path(__file__).resolve().parents[2])
if _PARENT not in sys.path:
    sys.path.insert(0, _PARENT)

from a3.a3_evidence_processor import ScoutArtifactStore, adapt_a2_return_to_prepared_intake, process_a3
from a4.a4_integrity_freeze import verify_and_freeze
from a5.a5_independent_disposition import prepare_inspection, submit_independent_review, validate_and_record
from common import DEFAULT_SCOUT_NAMESPACE_UUID, atomic_write_json, utf8_sha256, utc_now_iso


def check_before_gate(
    store: ScoutArtifactStore,
    a4_submission_ref: dict[str, Any],
    a5_disposition_ref: dict[str, Any] | None,
    a5_envelope_ref: dict[str, Any],
    now_utc: datetime | None = None,
) -> dict[str, Any]:
    if a5_disposition_ref is None:
        return {"status": "BLOCKED", "reason": "Missing A5 disposition", "released_uuids": [], "sidecar_access_outcome": "NOT_CHECKED"}

    env = store.get_artifact(a5_envelope_ref)
    sidecar_url = env.get("sidecar_url", "")
    sc_res = store.resolve_sidecar_url(sidecar_url, now_utc=now_utc)
    if sc_res["outcome"] != "ACTIVE":
        return {
            "status": "BLOCKED",
            "reason": f"Sidecar access blocked: {sc_res['outcome']}",
            "sidecar_access_outcome": sc_res["outcome"],
            "released_uuids": [],
        }

    disp = store.get_artifact(a5_disposition_ref)
    if disp.get("release_decision") != "AUTHORIZED" or not disp.get("authorized_uuids"):
        return {
            "status": "BLOCKED",
            "reason": f"A5 release_decision={disp.get('release_decision')!r}",
            "sidecar_access_outcome": "ACTIVE",
            "released_uuids": [],
        }

    return {
        "status": "PASS",
        "sidecar_access_outcome": "ACTIVE",
        "sidecar_url": sidecar_url,
        "released_uuids": list(disp["authorized_uuids"]),
        "sidecar_data": sc_res["data"],
        "a4_submission": store.get_artifact(a4_submission_ref),
    }


def promote_selected_job_to_b(
    gate_result: dict[str, Any],
    selected_uuid: str,
    requirements_taxonomy: list[dict[str, Any]],
    candidate_id: str,
    out_dir: Path,
    target_id: str | None = None,
) -> dict[str, Any]:
    """Emit SEALED_A_ENVELOPE.json + stationary sidecar for Leg B B1 ingress."""
    if gate_result.get("status") != "PASS":
        raise ValueError(f"Before Gate is not PASS: {gate_result.get('status')!r}")
    if selected_uuid not in gate_result.get("released_uuids", []):
        raise ValueError(f"Selected UUID {selected_uuid!r} is not in released_uuids")

    sidecar = gate_result["sidecar_data"]
    obs = next((o for o in sidecar["observations"] if o["observation_uuid"] == selected_uuid), None)
    if obs is None:
        raise ValueError(f"Observation {selected_uuid!r} not found in sidecar")

    payload = obs["preserved_parsed_payload"]
    raw_posting = payload["raw_posting"]
    exact_sha = utf8_sha256(raw_posting)
    run_id = payload["run_id"]
    tgt_id = target_id or f"TGT-{selected_uuid[:8]}"
    sidecar_id = f"SC-{run_id}"

    b_sidecar = {
        "sidecar_id": sidecar_id,
        "version": 1,
        "status": "ACTIVE",
        "raw_posting": raw_posting,
        "raw_posting_sha256": exact_sha,
    }
    sealed_a = {
        "run_id": run_id,
        "job_uuid": selected_uuid,
        "target_id": tgt_id,
        "candidate_id": candidate_id,
        "sidecar_id": sidecar_id,
        "sidecar_path": f"{sidecar_id}.json",
        "original_content_sha256": exact_sha,
        "Z_state": {"target_id": tgt_id},
        "A_scout": {
            "company": payload["company"],
            "title": payload["title"],
            "source_url": payload["source_url"],
            "requirements_taxonomy": requirements_taxonomy,
        },
        "sealed_at": utc_now_iso(),
    }

    to_seg_b = out_dir / "to_seg_b"
    sidecars_dir = out_dir / "sidecars"
    env_path = to_seg_b / f"{run_id}_SEALED_A_ENVELOPE.json"
    sc_path = sidecars_dir / f"{sidecar_id}.json"
    atomic_write_json(env_path, sealed_a)
    atomic_write_json(sc_path, b_sidecar)
    return {"envelope_path": str(env_path), "sidecar_path": str(sc_path), "sealed_a_envelope": sealed_a, "sidecar": b_sidecar}


def run_acceptance_suite() -> None:
    from a1.a1_scout_compile import compile_certified_a1_disk
    from a2.a2_dispatch_retrieve import A2DispatchHost

    with tempfile.TemporaryDirectory() as tmp:
        store = ScoutArtifactStore(Path(tmp))
        disk = compile_certified_a1_disk({
            "soc_code": "43-9021", "soc_alternative": "15-1299",
            "naics_code": "518210", "naics_alternative": "541690",
            "zip_code": "48393", "max_miles": 20, "min_run": 5, "max_run": 15,
        })
        a2_res = A2DispatchHost().execute_dispatch(
            disk, "RUN-BG", "DSP-BG", "spark-a3",
            candidate_postings=[
                {"company": "DataCore MI", "title": "Coordinator", "location": "Wixom, MI", "pay": None, "raw_posting": "Coordinator in Wixom MI.", "source_url": "https://jobs.example/1"},
                {"company": "OutOfScope Corp", "title": "Chef", "location": "Austin, TX", "pay": None, "raw_posting": "Chef in Austin TX.", "source_url": "https://jobs.example/2"},
                {"company": "Advance Plumbing", "title": "Clerk", "location": "Walled Lake, MI", "pay": None, "raw_posting": "Clerk in Walled Lake MI.", "source_url": "https://jobs.example/3"},
            ],
        )
        intake_ref = adapt_a2_return_to_prepared_intake(store, disk, a2_res)
        t0 = datetime(2026, 11, 23, 19, 0, 0, tzinfo=timezone.utc)
        a3_res = process_a3(store, intake_ref, DEFAULT_SCOUT_NAMESPACE_UUID, "op-bg-1", now_utc=t0)
        a4_res = verify_and_freeze(store, disk, intake_ref, a3_res, now_utc=t0)
        assert a4_res["status"] == "READY_FOR_A5"

        insp = prepare_inspection(store, a4_res["a4_submission_ref"], now_utc=t0)
        obs = insp["inspection_request"]["observations"]
        u0, u1, u2 = obs[0]["observation_uuid"], obs[1]["observation_uuid"], obs[2]["observation_uuid"]

        # 1. Valid ACCEPT / REJECT / HOLD
        rev_ref = submit_independent_review(
            store, insp["inspection_request_ref"], actor_id="reviewer-a5",
            decisions=[
                {"observation_uuid": u0, "disposition": "ACCEPT", "cited_pointer": obs[0]["source_pointer"]},
                {"observation_uuid": u1, "disposition": "REJECT", "cited_pointer": obs[1]["source_pointer"]},
                {"observation_uuid": u2, "disposition": "HOLD", "cited_pointer": obs[2]["source_pointer"]},
            ],
        )
        a5_res = validate_and_record(store, insp["inspection_request_ref"], rev_ref)
        assert a5_res["authorized_uuids"] == [u0]
        gate = check_before_gate(store, a4_res["a4_submission_ref"], a5_res["a5_disposition_ref"], a5_res["a5_envelope_ref"], now_utc=t0)
        assert gate["status"] == "PASS" and gate["released_uuids"] == [u0]

        # 2. Bad citation blocked
        bad_cit_ref = submit_independent_review(
            store, insp["inspection_request_ref"], actor_id="reviewer-a5",
            decisions=[
                {"observation_uuid": u0, "disposition": "ACCEPT", "cited_pointer": "records[99]"},
                {"observation_uuid": u1, "disposition": "REJECT"},
                {"observation_uuid": u2, "disposition": "HOLD"},
            ],
        )
        assert validate_and_record(store, insp["inspection_request_ref"], bad_cit_ref)["status"] == "VALIDATION_FAILED"

        # 3. All HOLD/REJECT blocks release
        empty_ref = submit_independent_review(
            store, insp["inspection_request_ref"], actor_id="reviewer-a5",
            decisions=[
                {"observation_uuid": u0, "disposition": "HOLD"},
                {"observation_uuid": u1, "disposition": "REJECT"},
                {"observation_uuid": u2, "disposition": "HOLD"},
            ],
        )
        empty_a5 = validate_and_record(store, insp["inspection_request_ref"], empty_ref)
        assert empty_a5["release_decision"] == "BLOCKED_EMPTY_ACCEPTED_SET"

        # 4. 30-day expiry blocked at Before Gate
        gate_exp = check_before_gate(store, a4_res["a4_submission_ref"], a5_res["a5_disposition_ref"], a5_res["a5_envelope_ref"], now_utc=t0 + timedelta(days=30))
        assert gate_exp["status"] == "BLOCKED" and gate_exp["sidecar_access_outcome"] == "SIDECAR_EXPIRED"

    print("ALL_A4_A5_BEFORE_GATE_ACCEPTANCE_TESTS_PASSED")


if __name__ == "__main__":
    run_acceptance_suite()
