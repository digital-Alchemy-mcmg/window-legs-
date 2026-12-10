"""Leg A sidecar persistence, independent of local approval."""
import base64
import hashlib
import json
import os
import re
import sys
from urllib.request import HTTPRedirectHandler, Request, build_opener

STORE_REPO = "digital-Alchemy-mcmg/mara-upstairs-store"
CONTENTS_BASE = f"https://api.github.com/repos/{STORE_REPO}/contents/"
HANDOFF_TO_SEG_B = "handoff/to_seg_b/{envelope_id}.json"
HANDOFF_TO_SEG_C = "handoff/to_seg_c/{envelope_id}.json"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def unavailable(code="UPSTAIRS_DISCONNECTED"):
    return {"ok": False, "errorCode": code, "sharedStatus": "UNAVAILABLE",
            "checkedInShared": False, "readBackVerified": False}


def sidecar_path(uri):
    if not isinstance(uri, str) or not re.fullmatch(r"sidecar://SC-[A-Za-z0-9-]{1,100}", uri):
        raise ValueError("Invalid sidecar URI")
    return f"shared_library/sidecars/{uri.removeprefix('sidecar://')}.json"


def check_in(uri, payload, *, transport=None):
    token = os.environ.get("MARA_UPSTAIRS_TOKEN", "").strip()
    if not token:
        return unavailable()
    try:
        remote_path = sidecar_path(uri)
        sha256 = hashlib.sha256(payload).hexdigest()
        url = CONTENTS_BASE + remote_path
        send = transport or build_opener(NoRedirect()).open
        headers = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
                   "Content-Type": "application/json", "Cache-Control": "no-cache"}
        body = json.dumps({"message": "Check in Leg A sidecar", "content": base64.b64encode(payload).decode("ascii")}).encode("utf-8")
        with send(Request(url, data=body, method="PUT", headers=headers), timeout=10) as result:
            if result.status not in (200, 201):
                return unavailable()
            commit = json.load(result)["commit"]["sha"]
        if not isinstance(commit, str) or not re.fullmatch(r"[a-f0-9]{40}", commit):
            return unavailable()
        with send(Request(f"{url}?ref={commit}", method="GET", headers=headers), timeout=10) as result:
            if result.status != 200:
                return unavailable()
            remote = json.load(result)
        if remote.get("encoding") != "base64" or remote.get("path") != remote_path:
            return unavailable()
        returned = base64.b64decode("".join(remote["content"].split()), validate=True)
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return unavailable()
    if hashlib.sha256(returned).hexdigest() != sha256:
        return unavailable("READBACK_MISMATCH")
    return {"ok": True, "sharedStatus": "AVAILABLE", "sharedLibraryPersisted": True,
            "readBackVerified": True, "checkedInShared": True, "storeRepo": STORE_REPO,
            "remotePath": remote_path, "sha256": sha256, "commitSha": commit}


if __name__ == "__main__":
    if sys.version_info[:2] != (3, 12):
        print(json.dumps(unavailable()))
        sys.exit(2)
    try:
        incoming = json.load(sys.stdin)
        data = base64.b64decode(incoming["content"], validate=True)
        receipt = check_in(incoming["sidecarUri"], data)
    except (OSError, ValueError, KeyError, TypeError):
        receipt = unavailable()
    print(json.dumps(receipt))
