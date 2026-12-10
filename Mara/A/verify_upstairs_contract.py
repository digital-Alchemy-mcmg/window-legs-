"""Contract tests; the only HTTP service contacted is a loopback fixture."""
import base64
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import sys
import threading
import unittest
from unittest.mock import patch
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parent))
from upstairs_store import check_in, sidecar_path

URI = "sidecar://SC-fixture-42"
DATA = b'{ "fixture": "leg A" }\n'
COMMIT = "a" * 40
REMOTE = "shared_library/sidecars/SC-fixture-42.json"


class CheckInTests(unittest.TestCase):
    def exercise(self, mode):
        calls = []
        uploaded = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def reply(self, status, value):
                self.send_response(status)
                self.end_headers()
                self.wfile.write(json.dumps(value).encode())

            def do_PUT(self):
                calls.append(("PUT", self.path))
                request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                uploaded.append(base64.b64decode(request["content"]))
                self.reply(503 if mode == "write" else 201, {"commit": {"sha": COMMIT}})

            def do_GET(self):
                calls.append(("GET", self.path))
                data = b"tampered" if mode == "mismatch" else uploaded[0]
                self.reply(503 if mode == "read" else 200, {"encoding": "base64", "path": REMOTE,
                    "content": base64.b64encode(data).decode()})

        with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                def local(req, timeout):
                    suffix = req.full_url.split("/contents/", 1)[1]
                    url = f"http://127.0.0.1:{server.server_port}/{suffix}"
                    return urlopen(Request(url, data=req.data, method=req.method), timeout=timeout)
                with patch.dict(os.environ, {"MARA_UPSTAIRS_TOKEN": "local-fixture-only"}):
                    result = check_in(URI, DATA, transport=local)
            finally:
                server.shutdown()
                thread.join()
        self.assertEqual(uploaded, [DATA])
        self.assertEqual(calls[0], ("PUT", f"/{REMOTE}"))
        if mode != "write":
            self.assertEqual(calls[1:], [("GET", f"/{REMOTE}?ref={COMMIT}")])
        else:
            self.assertEqual(len(calls), 1)
        return result

    def test_missing_token(self):
        with patch.dict(os.environ, {"MARA_UPSTAIRS_TOKEN": ""}):
            result = check_in(URI, DATA, transport=lambda *_a, **_kw: self.fail("unexpected transport"))
        self.assertEqual(result["errorCode"], "UPSTAIRS_DISCONNECTED")
        self.assertFalse(result["checkedInShared"])

    def test_write_error(self):
        self.assertEqual(self.exercise("write")["errorCode"], "UPSTAIRS_DISCONNECTED")

    def test_read_error(self):
        self.assertEqual(self.exercise("read")["errorCode"], "UPSTAIRS_DISCONNECTED")

    def test_mismatch(self):
        result = self.exercise("mismatch")
        self.assertEqual(result["errorCode"], "READBACK_MISMATCH")
        self.assertFalse(result["checkedInShared"])
        self.assertFalse(result["readBackVerified"])

    def test_verified(self):
        result = self.exercise("exact")
        self.assertTrue(result["checkedInShared"])
        self.assertTrue(result["sharedLibraryPersisted"])
        self.assertTrue(result["readBackVerified"])
        self.assertEqual(result["sha256"], hashlib.sha256(DATA).hexdigest())
        self.assertEqual(result["commitSha"], COMMIT)
        self.assertEqual(result["remotePath"], REMOTE)

    def test_path_boundary(self):
        self.assertEqual(sidecar_path(URI), REMOTE)
        for uri in ("sidecar://SC-../secret", "sidecar://SC-x?ref=other", "https://example.com"):
            with self.assertRaises(ValueError):
                sidecar_path(uri)


if __name__ == "__main__":
    unittest.main(verbosity=2)
