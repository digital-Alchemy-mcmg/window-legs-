"""Manual A3/A4/A5/Before Gate acceptance; no automated Scout imports."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from a3.a3_evidence_processor import ScoutArtifactStore, adapt_manual_submission_to_prepared_intake, process_a3
from a4.a4_integrity_freeze import verify_and_freeze
from a5.a5_independent_disposition import prepare_inspection, submit_independent_review, validate_and_record
from a5.Before_Gate.before_gate import check_before_gate, promote_selected_job_to_b
from common import DEFAULT_SCOUT_NAMESPACE_UUID, utf8_sha256

RAW = "Fixture only, not a real vacancy.—Keep original bytes."

class ManualA5(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix='a5_manual_')
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.store = ScoutArtifactStore(self.root / 'store')
        self.t0 = datetime(2026, 12, 10, 12, 0, tzinfo=timezone.utc)
        ref = adapt_manual_submission_to_prepared_intake(self.store, raw_posting=RAW, run_id='RUN-MAN-A5', now_utc=self.t0)
        a3 = process_a3(self.store, ref, DEFAULT_SCOUT_NAMESPACE_UUID, 'OP-A5-FIXTURE', producer_actor_id='operator-manual-ingress', now_utc=self.t0)
        a4 = verify_and_freeze(self.store, None, ref, a3, now_utc=self.t0)
        self.assertEqual(a4['status'], 'READY_FOR_A5')
        self.a4 = a4['a4_submission_ref']
        req = prepare_inspection(self.store, self.a4, now_utc=self.t0)
        self.req = req['inspection_request_ref']
        self.obs = req['inspection_request']['observations'][0]

    def review(self, actor='fixture-independent-reviewer', auth=True, choice='ACCEPT', **overrides):
        decision = {'observation_uuid': self.obs['observation_uuid'], 'cited_pointer': self.obs['source_pointer'], 'disposition': choice, **overrides}
        ref = submit_independent_review(self.store, self.req, actor, [decision], authenticated=auth)
        return validate_and_record(self.store, self.req, ref)

    def gate(self, result, time=None):
        return check_before_gate(self.store, self.a4, result['a5_disposition_ref'], result['a5_envelope_ref'], now_utc=time or self.t0)

    def test_authorizes_and_seals_exact_posting(self):
        result = self.review()
        self.assertEqual(result['release_decision'], 'AUTHORIZED')
        gate = self.gate(result)
        self.assertEqual(gate['status'], 'PASS')
        output = promote_selected_job_to_b(gate, self.obs['observation_uuid'], [{'term': 'fixture'}], 'FIXTURE', self.root / 'promoted')
        self.assertEqual(output['sealed_a_envelope']['original_content_sha256'], utf8_sha256(RAW))
        self.assertEqual(output['sidecar']['raw_posting'], RAW)
        self.assertTrue(Path(output['envelope_path']).is_file())

    def test_collusion_blocks(self):
        result = self.review(actor='operator-manual-ingress')
        self.assertEqual(result['status'], 'VALIDATION_FAILED')
        self.assertEqual(self.gate(result)['status'], 'BLOCKED')

    def test_hold_and_reject_block(self):
        for choice in ['HOLD', 'REJECT']:
            with self.subTest(choice=choice):
                result = self.review(choice=choice)
                self.assertEqual(result['release_decision'], 'BLOCKED_EMPTY_ACCEPTED_SET')
                self.assertEqual(self.gate(result)['status'], 'BLOCKED')

    def test_invalid_citation_and_scope_conflict_block(self):
        for change in [{'cited_pointer': 'records[99]'}, {'mandatory_scope_conflict': True}]:
            with self.subTest(change=change):
                self.assertEqual(self.review(**change)['status'], 'VALIDATION_FAILED')

    def test_unauthenticated_blocks(self):
        result = self.review(auth=False)
        self.assertEqual(result['status'], 'VALIDATION_FAILED')
        self.assertIn('Unauthenticated reviewer', result['errors'])

    def test_expired_sidecar_blocks(self):
        gate = self.gate(self.review(), self.t0 + timedelta(days=30))
        self.assertEqual(gate['status'], 'BLOCKED')
        self.assertEqual(gate['sidecar_access_outcome'], 'SIDECAR_EXPIRED')

if __name__ == '__main__':
    unittest.main(verbosity=2)
