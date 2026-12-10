"""A5 HTTP bridge for isolated Leg A manual-review fixtures."""
import json
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from a3.a3_evidence_processor import ScoutArtifactStore
from a5.a5_independent_disposition import prepare_inspection, submit_independent_review, validate_and_record
from a5.Before_Gate.before_gate import check_before_gate, promote_selected_job_to_b
from common import canonical_json_sha256

SAFE_ID = re.compile(r'[A-Za-z0-9_-]{1,160}')

def within(p, base):
    p = Path(p)
    if p.resolve() != p.absolute() or not p.is_relative_to(base):
        raise ValueError('Artifact path is outside its allowed local store')
    return p

class LocalStore(ScoutArtifactStore):
    def get_artifact(self, ref):
        art = within(ref['path'], self.root / 'artifacts')
        data = super().get_artifact({**ref, 'path':str(art)})
        if canonical_json_sha256(data, exclude_top_key='artifact_sha256') != ref.get('sha256'):
            raise ValueError('Persisted artifact SHA-256 mismatch')
        return data

    def put_artifact(self, artifact_id, data):
        if not SAFE_ID.fullmatch(artifact_id):
            raise ValueError('Invalid artifact identifier')
        within(self.root / 'artifacts' / (artifact_id + '.json'), self.root / 'artifacts')
        return super().put_artifact(artifact_id, data)

    def resolve_sidecar_url(self, sidecar_url, now_utc=None):
        if not isinstance(sidecar_url, str) or not sidecar_url.startswith('sidecar://SC-'):
            raise ValueError('Invalid sidecar URI')
        name = sidecar_url.removeprefix('sidecar://')
        if not SAFE_ID.fullmatch(name):
            raise ValueError('Invalid sidecar identifier')
        for folder in ('sidecars_active','sidecars_archive'):
            within(self.root / folder / (name + '.json'), self.root / folder)
        return super().resolve_sidecar_url(sidecar_url, now_utc)

def process(req):
    root = Path(req['store_dir'])
    for folder in ('artifacts','ledger','sidecars_active','sidecars_archive'):
        within(root / folder, root)
    store = LocalStore(root)
    store.root = root
    a4ref = req['a4_submission_ref']
    a4 = store.get_artifact(a4ref)
    if (a4.get('status') != 'READY_FOR_A5' or a4.get('ingress_mode') != 'OPERATOR_SUPPLIED_TEXT'
        or a4.get('disk_id') is not None or a4.get('disk_sha256') is not None
        or canonical_json_sha256(a4, exclude_top_key='submission_sha256') != a4.get('submission_sha256')):
        raise ValueError('A5 requires an intact manual A4 frozen submission')
    sc = store.resolve_sidecar_url(a4['sidecar_url'])
    if sc['outcome'] != 'ACTIVE':
        return {'ok':False,'status':'BLOCKED','errors':[sc['outcome']]}
    if canonical_json_sha256(sc['data']) != a4['sidecar_sha256']:
        raise ValueError('Persisted sidecar SHA-256 mismatch')
    if req['action'] == 'prepare':
        return {'ok':True,'status':'REVIEW_REQUIRED', **prepare_inspection(store, a4ref)}
    ref = req['inspection_request_ref']
    inspection = store.get_artifact(ref)
    if (inspection.get('a4_submission_ref') != a4ref or inspection.get('a4_submission_digest') != a4['submission_sha256']
        or inspection.get('producer_actor_id') != a4['producer_actor_id']
        or canonical_json_sha256(inspection, exclude_top_key='inspection_request_digest') != inspection.get('inspection_request_digest')):
        raise ValueError('Inspection request does not match frozen A4')
    review = submit_independent_review(store, ref, req['reviewer_actor_id'], req['decisions'], authenticated=req['authenticated'])
    decision = validate_and_record(store, ref, review)
    gate = check_before_gate(store, a4ref, decision['a5_disposition_ref'], decision['a5_envelope_ref'])
    authorized = decision.get('release_decision') == 'AUTHORIZED' and gate['status'] == 'PASS'
    status = decision.get('release_decision', decision['status']) if decision['status'] != 'VALIDATION_FAILED' else 'VALIDATION_FAILED'
    if status == 'AUTHORIZED' and not authorized:
        status = 'BLOCKED'
    result = {'ok':authorized,'status':status,
              'review_scope':'SYNTHETIC_FIXTURE_ONLY','decision':decision,'review_ref':review,
              'before_gate':{k:v for k,v in gate.items() if k not in ('sidecar_data','a4_submission')}}
    if authorized and req.get('promote_to_b'):
        if len(gate['released_uuids']) != 1:
            raise ValueError('Exactly one accepted manual observation is required for local promotion')
        run_id = a4['run_id']
        if not SAFE_ID.fullmatch(run_id):
            raise ValueError('Invalid promotion run identifier')
        env_id = store.get_artifact(decision['a5_envelope_ref'])['envelope_id']
        if not SAFE_ID.fullmatch(env_id):
            raise ValueError('Invalid envelope identifier')
        out_dir = within(root / 'promoted_to_b' / decision['a5_disposition_ref']['artifact_id'], root)
        promotion = promote_selected_job_to_b(gate, gate['released_uuids'][0], req['requirements_taxonomy'], req['candidate_id'], out_dir)
        result['local_promotion'] = {k:v for k,v in promotion.items() if k != 'sidecar'}
        result['local_promotion']['target_paths'] = {
            'envelope':f'handoff/to_seg_b/{env_id}.json',
            'sidecar':f'shared_library/sidecars/{promotion["sidecar"]["sidecar_id"]}.json',
        }
    return result

if __name__ == '__main__':
    if sys.version_info[:2] != (3,12):
        print(json.dumps({'ok':False,'status':'RUNTIME_UNAVAILABLE'}))
    else:
        try:
            print(json.dumps(process(json.load(sys.stdin)), ensure_ascii=False))
        except (ValueError, OSError, KeyError, TypeError, AttributeError) as exc:
            print(json.dumps({'ok':False,'status':'BLOCKED','errors':[str(exc)]}, ensure_ascii=False))
