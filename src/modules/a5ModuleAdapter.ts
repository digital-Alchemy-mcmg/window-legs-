import type { A5ReviewInput, ChamberModuleAdapter, ChamberModuleResult } from '../types/mara';

export interface A5Inspection {
  inspection_request_ref: Record<string, unknown>;
  inspection_request: {
    inspection_request_id: string;
    producer_actor_id: string;
    observations: Array<{ observation_uuid: string; source_pointer: string; title?: string; company?: string }>;
  };
}

export const a5ModuleAdapter: ChamberModuleAdapter = {
  moduleId: 'a5.a5_independent_disposition', moduleName: 'A5 Disposition & Before Gate (Python)',
  moduleVersion: 'SCOUT_A5_DISPOSITION_v1', executionMode: 'live_module',
  startRun(submission, callbacks) {
    const abort = new AbortController();
    const { upstream, inspection, review } = submission.payload as {
      upstream: { store_dir: string; a4_result: { a4_submission_ref: unknown } };
      inspection?: A5Inspection; review?: A5ReviewInput;
    };
    void (async () => {
      try {
        const action = review && inspection ? 'dispose' : 'prepare';
        callbacks.onEvent({ level: 'info', stage: action, message: 'Running A5 ' + action + ' against the frozen local A4 submission.' });
        const response = await fetch('/api/chambers/a5/' + action, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: abort.signal,
          body: JSON.stringify({ store_dir: upstream.store_dir, a4_submission_ref: upstream.a4_result.a4_submission_ref,
            ...(action === 'dispose' ? { ...review, inspection_request_ref: inspection?.inspection_request_ref, authenticated: true } : {}) }),
        });
        const data = await response.json();
        if (abort.signal.aborted) return;
        const prepared = action === 'prepare' && response.ok && data.status === 'REVIEW_REQUIRED';
        const clear = action === 'dispose' && response.ok && data.status === 'AUTHORIZED' && data.before_gate?.status === 'PASS';
        const retained = prepared ? data as A5Inspection : inspection;
        const blockers: string[] = prepared ? ['Awaiting fixture review; no disposition has been made.'] : clear ? [] : [
          ...(data.errors ?? data.decision?.errors ?? []), ...(data.before_gate?.reason ? [data.before_gate.reason] : []),
        ];
        if (!prepared && !clear && !blockers.length) blockers.push(data.status ?? 'A5 did not return an authorization receipt.');
        const id = retained?.inspection_request.inspection_request_id ?? null;
        const result: ChamberModuleResult = {
          runId: submission.runId, attemptNumber: submission.attemptNumber, completedAt: new Date().toISOString(),
          artifactId: data.decision?.a5_disposition_ref?.artifact_id ?? id, artifactVersion: data.status ?? null,
          schemaOrFormat: prepared ? 'SCOUT_A5_INSPECTION_REQUEST_v1' : 'SCOUT_A5_DISPOSITION_v1',
          payload: { ...data, inspection: retained, store_dir: upstream.store_dir },
          artifactLocation: data.decision?.a5_disposition_ref?.path ?? retained?.inspection_request_ref.path as string | undefined ?? null,
          humanPreview: {kind:'table',title: prepared ? 'A5 inspection request' : 'A5 disposition / Before Gate',
            columns:['Field','Observed'],rows:[['Status',data.status ?? 'BLOCKED'],['Before Gate',data.before_gate?.status ?? 'Not run'],
              ['Scope', 'Local synthetic review only; independent identity unverified'], ...blockers.map(x=>['Reason',x])]},
          warnings: blockers, downstreamDestination: 'B1 Not connected; no live dispatch',
          verification: { disposition: clear ? 'verified' : 'held', independentVerificationStatus:'not_verified',
            receipt: data.decision?.a5_disposition_ref?.artifact_id ?? null, blockers,
            checks: blockers.map((message,index)=>({id:'a5-'+index,label:'Disposition boundary',expected:'AUTHORIZED / PASS',
              observed:message,evidence:message,status:prepared?'pending':'fail'})) },
        };
        callbacks.onComplete(result);
      } catch (error) {
        if (!abort.signal.aborted) callbacks.onFailure({ code:'A5_BRIDGE_ERROR', stage:'disposition',
          message:error instanceof Error ? error.message : 'A5 bridge did not return a receipt.', retryable:true, occurredAt:new Date().toISOString() });
      }
    })();
    return {abort:()=>abort.abort()};
  },
};
