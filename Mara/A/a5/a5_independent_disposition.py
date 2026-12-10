"""MARA Leg A — Stage A5: Independent Evidence Disposition (Scout_A4_A5_Build_Spec.md §3-§4).

Enforces distinct authenticated reviewer (blocks A3/A5 same-actor collusion),
per-UUID ACCEPT / REJECT / HOLD dispositions, citation resolution, and
BLOCKED_EMPTY_ACCEPTED_SET when zero UUIDs are accepted. Pure Python 3.12 stdlib only.
"""
from __future__ import annotations

from datetime import datetime
from pathlib import Path
import sys
from typing import Any
import uuid

_PARENT = str(Path(__file__).resolve().parent.parent)
if _PARENT not in sys.path:
    sys.path.insert(0, _PARENT)

from a3.a3_evidence_processor import ScoutArtifactStore
from common import canonical_json_sha256, utc_now_iso

VALID_DISPOSITIONS = frozenset({"ACCEPT", "REJECT", "HOLD"})


def prepare_inspection(
    store: ScoutArtifactStore,
    a4_submission_ref: dict[str, Any],
    criteria_version: str = "CRIT-v1",
    intent_version: str = "INTENT-v1",
    now_utc: datetime | None = None,
) -> dict[str, Any]:
    sub = store.get_artifact(a4_submission_ref)
    if sub.get("status") != "READY_FOR_A5":
        raise ValueError(f"A4 submission is not READY_FOR_A5: {sub.get('status')!r}")

    sidecar_res = store.resolve_sidecar_url(sub["sidecar_url"], now_utc=now_utc)
    if sidecar_res["outcome"] != "ACTIVE":
        raise ValueError(f"Sidecar unavailable for A5 inspection: {sidecar_res['outcome']}")
    sidecar = sidecar_res["data"]

    req_id = f"REQ-A5-{uuid.uuid4().hex[:8]}"
    obs_pointers = [
        {
            "observation_uuid": o["observation_uuid"],
            "source_pointer": o["source_pointer"],
            "source_url": o["source_url"],
            "company": o["preserved_parsed_payload"].get("company"),
            "title": o["preserved_parsed_payload"].get("title"),
        }
        for o in sidecar["observations"]
    ]
    req = {
        "schema_version": "SCOUT_A5_INSPECTION_REQUEST_v1",
        "inspection_request_id": req_id,
        "a4_submission_ref": a4_submission_ref,
        "a4_submission_digest": sub["submission_sha256"],
        "producer_actor_id": sub["producer_actor_id"],
        "sidecar_url": sub["sidecar_url"],
        "sidecar_sha256": sub["sidecar_sha256"],
        "frozen_envelope_ref": sub["frozen_envelope_ref"],
        "criteria_version": criteria_version,
        "intent_version": intent_version,
        "observations": obs_pointers,
    }
    req["inspection_request_digest"] = canonical_json_sha256(req, exclude_top_key="inspection_request_digest")
    req_ref = store.put_artifact(req_id, req)
    return {"inspection_request_ref": req_ref, "inspection_request": req}


def submit_independent_review(
    store: ScoutArtifactStore,
    inspection_request_ref: dict[str, Any],
    actor_id: str,
    decisions: list[dict[str, Any]],
    authenticated: bool = True,
) -> dict[str, Any]:
    req = store.get_artifact(inspection_request_ref)
    review_id = f"REV-A5-{uuid.uuid4().hex[:8]}"
    review = {
        "review_id": review_id,
        "actor_id": actor_id,
        "authenticated": authenticated,
        "inspection_request_id": req["inspection_request_id"],
        "inspection_request_digest": req["inspection_request_digest"],
        "a4_submission_digest": req["a4_submission_digest"],
        "criteria_version": req["criteria_version"],
        "intent_version": req["intent_version"],
        "decisions": list(decisions),
        "timestamp": utc_now_iso(),
    }
    return store.put_artifact(review_id, review)


def validate_and_record(
    store: ScoutArtifactStore,
    inspection_request_ref: dict[str, Any],
    independent_review_ref: dict[str, Any],
) -> dict[str, Any]:
    req = store.get_artifact(inspection_request_ref)
    rev = store.get_artifact(independent_review_ref)

    errors: list[str] = []
    if not rev.get("authenticated"):
        errors.append("Unauthenticated reviewer")
    if rev.get("actor_id") == req.get("producer_actor_id"):
        errors.append(f"Same-actor A3/A5 collusion blocked: {rev.get('actor_id')!r}")
    if rev.get("inspection_request_id") != req.get("inspection_request_id"):
        errors.append("inspection_request_id mismatch")
    if rev.get("inspection_request_digest") != req.get("inspection_request_digest"):
        errors.append("inspection_request_digest mismatch")
    if rev.get("a4_submission_digest") != req.get("a4_submission_digest"):
        errors.append("a4_submission_digest mismatch")
    if rev.get("criteria_version") != req.get("criteria_version") or rev.get("intent_version") != req.get("intent_version"):
        errors.append("criteria_version / intent_version mismatch")

    expected_uuids = {o["observation_uuid"]: o for o in req["observations"]}
    seen_uuids: set[str] = set()
    authorized_uuids: list[str] = []

    for dec in rev.get("decisions", []):
        u = dec.get("observation_uuid")
        disp = dec.get("disposition")
        if u not in expected_uuids:
            errors.append(f"Unknown observation_uuid in review: {u!r}")
            continue
        if u in seen_uuids:
            errors.append(f"Duplicate decision for {u!r}")
            continue
        seen_uuids.add(u)
        if disp not in VALID_DISPOSITIONS:
            errors.append(f"Invalid disposition {disp!r}")
            continue
        # Citation resolution check if cited_pointer supplied
        cited = dec.get("cited_pointer")
        if cited is not None and cited != expected_uuids[u]["source_pointer"]:
            errors.append(f"Bad citation pointer {cited!r} for {u!r}")
        if disp == "ACCEPT" and dec.get("mandatory_scope_conflict"):
            errors.append(f"Mandatory scope conflict prevents ACCEPT for {u!r}")
        if disp == "ACCEPT":
            authorized_uuids.append(u)

    if seen_uuids != set(expected_uuids.keys()):
        errors.append("Incomplete UUID coverage in independent review")

    if errors:
        return {
            "status": "VALIDATION_FAILED",
            "release_decision": "BLOCKED_VALIDATION_FAILED",
            "authorized_uuids": [],
            "errors": errors,
            "a5_disposition_ref": None,
            "a5_envelope_ref": req["frozen_envelope_ref"],
        }

    if not authorized_uuids:
        release_decision = "BLOCKED_EMPTY_ACCEPTED_SET"
    else:
        release_decision = "AUTHORIZED"

    decision_id = f"DEC-A5-{uuid.uuid4().hex[:8]}"
    ledger_entry = {
        "decision_id": decision_id,
        "actor_id": rev["actor_id"],
        "decisions": rev["decisions"],
        "authorized_uuids": authorized_uuids,
        "timestamp": utc_now_iso(),
    }
    ledger_ref = store.put_artifact(f"ledger_{decision_id}", ledger_entry)

    # Update envelope while keeping A4 frozen snapshot intact
    env = store.get_artifact(req["frozen_envelope_ref"])
    env["stage_state"] = "A5_DISPOSITION_RECORDED"
    env["a5_decision_id"] = decision_id
    env["receipt_refs"].append(ledger_ref)
    a5_env_ref = store.put_artifact(f"{env['envelope_id']}_a5", env)

    disp_doc = {
        "schema_version": "SCOUT_A5_DISPOSITION_v1",
        "decision_id": decision_id,
        "status": "COMPLETE",
        "release_decision": release_decision,
        "a4_submission_ref": req["a4_submission_ref"],
        "sidecar_url": req["sidecar_url"],
        "sidecar_sha256": req["sidecar_sha256"],
        "authorized_uuids": authorized_uuids,
        "decisions": rev["decisions"],
        "ledger_ref": ledger_ref,
        "a5_envelope_ref": a5_env_ref,
    }
    disp_ref = store.put_artifact(decision_id, disp_doc)

    return {
        "status": "COMPLETE",
        "release_decision": release_decision,
        "authorized_uuids": authorized_uuids,
        "a5_disposition_ref": disp_ref,
        "a5_envelope_ref": a5_env_ref,
    }
