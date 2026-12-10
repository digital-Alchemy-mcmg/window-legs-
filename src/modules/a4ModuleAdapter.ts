import type { ChamberModuleAdapter, ChamberModuleResult } from '../types/mara';
import type { A3ManualSuccessResponse } from './a3ModuleAdapter';

export const a4ModuleAdapter: ChamberModuleAdapter = {
  moduleId: 'a4.a4_integrity_freeze', moduleName: 'MARA A4 Integrity Freeze (Python)',
  moduleVersion: 'SCOUT_A4_SUBMISSION_v1', executionMode: 'live_module',
  startRun(submission, callbacks) {
    const abort = new AbortController();
    const input = submission.payload as A3ManualSuccessResponse | null;
    void (async () => {
      try {
        if (!input?.store_dir || !input.intake_ref || !input.a3_result) throw new Error('Approved A3 local artifacts are required.');
        callbacks.onEvent({ level: 'info', stage: 'integrity_freeze', message: 'Rechecking persisted A3 intake, receipt, and sidecar in Python.' });
        const response = await fetch('/api/chambers/a4/freeze', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: abort.signal,
          body: JSON.stringify({ store_dir: input.store_dir, intake_ref: input.intake_ref, a3_result: input.a3_result }),
        });
        const data = await response.json();
        if (abort.signal.aborted) return;
        const result = data.a4_result;
        const output = result?.submission;
        const ready = response.ok && data.ok === true && result?.status === 'READY_FOR_A5' &&
          output?.status === 'READY_FOR_A5' && output?.schema_version === 'SCOUT_A4_SUBMISSION_v1' &&
          output?.mode === 'INSPECTION_ONLY' && output?.ingress_mode === 'OPERATOR_SUPPLIED_TEXT' &&
          output?.disk_id === null && output?.disk_sha256 === null && typeof output?.submission_id === 'string';
        if (!ready && data.status !== 'BLOCKED') throw new Error(data.message ?? 'A4 returned no valid freeze receipt.');
        const failed: string[] = ready ? [] : Array.isArray(result?.blocked_receipt?.failed_checks)
          ? result.blocked_receipt.failed_checks : ['A4 verification blocked without failed-check details.'];
        const record: ChamberModuleResult = {
          runId: submission.runId, attemptNumber: submission.attemptNumber, completedAt: new Date().toISOString(),
          artifactId: ready ? output.submission_id : null, artifactVersion: ready ? output.submission_sha256 : null,
          schemaOrFormat: ready ? output.schema_version : 'A4 blocked receipt', payload: data,
          artifactLocation: ready ? result.a4_submission_ref.path : null,
          humanPreview: { kind: 'table', title: ready ? 'A4 frozen submission' : 'Held — Verification defect',
            columns: ['Field', 'Value'], rows: ready ? Object.entries(output).map(([key, value]) => [key,
              value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value)])
              : failed.map((value, index) => ['failed_checks[' + index + ']', value]) },
          warnings: failed, downstreamDestination: 'A5 Disposition (requires approved A4 and verified A5 bridge)',
          provenance: ready ? { digest: output.submission_sha256, generatedAt: output.timestamp,
            sourceRefs: [input.store_dir, input.intake_ref.path, input.a3_result.a3_receipt_ref.path] } : null,
          verification: { disposition: ready ? 'verified' : 'held', independentVerificationStatus: 'not_verified',
            receipt: ready ? 'receipt:' + output.submission_id : null, blockers: failed,
            checks: ready ? [{ id: 'a4-integrity', label: 'Persisted A3 evidence and freeze', expected: 'READY_FOR_A5',
              observed: output.status, status: 'pass', evidence: output.submission_sha256 }]
              : failed.map((message, index) => ({ id: 'a4-block-' + index, label: 'Freeze verification',
                expected: 'Pass', observed: message, status: 'fail', evidence: message })) },
        };
        callbacks.onComplete(record);
      } catch (error) {
        if (!abort.signal.aborted) callbacks.onFailure({ code: 'A4_BRIDGE_ERROR', stage: 'integrity_freeze',
          message: error instanceof Error ? error.message : 'A4 execution failed.', retryable: true, occurredAt: new Date().toISOString() });
      }
    })();
    return { abort: () => abort.abort() };
  },
};
