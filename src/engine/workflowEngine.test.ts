import test from 'node:test';
import assert from 'node:assert/strict';
import {
  admitSuppliedPosting,
  applyVoyantProbeResult,
  approveChamber,
  recordA3UpstairsCheckIn,
  beginChamberRun,
  canAdmitPosting,
  canApproveChamber,
  canRetryChamber,
  canStartChamber,
  completeChamberRun,
  createInitialState,
  failChamberCheckIn,
  getChamberStatusText,
  getFlowSummary,
  markChamberHung,
  openDisapproveBox,
  recordChamberExecutionEvent,
  restartLeg,
  retryChamberWithReason,
  setA3ServerStatus,
  setVoyantUrl,
  submitDisapproveReason,
  updateChamberProgress,
  updateDisapproveDraft,
  updateManualJobIngressDraft,
  updatePostingDraft,
} from './workflowEngine.ts';
import { DEFAULT_MODULE_REGISTRY, buildChamberInputSubmission } from './moduleRegistry.ts';
import { DEMO_VOYANT_URL, SYNTHETIC_POSTING } from '../data/syntheticWorkflow.ts';

test('A5 consumes approved frozen A4 only, holds invalid and empty reviews, and never connects B1', () => {
  let state = createInitialState('scout');
  state = { ...state, a5ServerStatus: {ok:true, pythonExecutable:'/usr/bin/python3.12', pythonVersion:'Python 3.12.3', runtimeCompatible:true,
    fixtureReview:true, reviewerIdentity:'NOT_CONNECTED', sourceIntegrity: Array.from({length:6}, (_,i)=>({path:String(i),sha256:'fixture',matched:true})),
    downstreamChamber:{B1:'Not connected'}}, chambers: {...state.chambers, A5:{...state.chambers.A5,status:'ready'}} };
  assert.equal(canStartChamber(state,'A5',{adapter:DEFAULT_MODULE_REGISTRY.A5}), false);
  state.chambers.A4 = {...state.chambers.A4, status:'approved', egress:{...state.chambers.A4.egress!, payload:{store_dir:'synthetic',
    a4_result:{status:'READY_FOR_A5',a4_submission_ref:{artifact_id:'SUB-A4-fixture'}}}}};
  const started = beginChamberRun(state,'A5');
  assert.equal(started.chambers.A5.status,'running');
  const result = {runId:started.chambers.A5.activeRunId!,attemptNumber:1,completedAt:new Date().toISOString(),
    artifactId:'fixture',artifactVersion:'1',schemaOrFormat:'SCOUT_A5_DISPOSITION_v1'};
  for (const status of ['VALIDATION_FAILED','BLOCKED_EMPTY_ACCEPTED_SET','REVIEW_REQUIRED']) {
    const held = completeChamberRun(started,'A5',{result:{...result,payload:{status}, verification:{disposition:'held',
      independentVerificationStatus:'not_verified',receipt:null,blockers:[status],checks:[]}}});
    assert.equal(held.chambers.A5.status,'held');
    assert.equal(canApproveChamber(held,'A5'),false);
  }
  const ready = completeChamberRun(started,'A5',{result:{...result,payload:{status:'AUTHORIZED',before_gate:{status:'PASS'}}}});
  assert.equal(canApproveChamber(ready,'A5'),true);
  const approved = approveChamber(ready,'A5');
  assert.equal(approved.chambers.A5.checkInStatus,'approved_local_not_checked_in');
  assert.equal(approved.selectedChamberByFlow.B,'B1');
  assert.equal(getChamberStatusText(approved,'B1',null),'Not connected');
  assert.equal(canStartChamber(approved,'B1',{adapter:null}),false);
});


test('A4 gates on approved persisted manual A3 and verified 3.12; ready stays local, blocked stays held, A5 stays disconnected', () => {
  let state = createInitialState('scout');
  const adapter = DEFAULT_MODULE_REGISTRY.A4;
  const matched = [1, 2, 3].map((i) => ({ path: String(i), sha256: 'digest', matched: true }));
  state = { ...state, a4ServerStatus: { ok: true, runtimeCompatible: true, runtimeError: null,
    pythonVersion: 'Python 3.12.3', pythonExecutable: '/usr/bin/python3.12', sourceIntegrity: matched,
    upstreamChamber: { A3: 'Required (OPERATOR_SUPPLIED_TEXT)' }, downstreamChamber: { A5: 'Not connected' } },
    chambers: { ...state.chambers, A4: { ...state.chambers.A4, status: 'ready' } } };
  assert.equal(canStartChamber(state, 'A4', { adapter }), false);
  const a3 = state.chambers.A3;
  state = { ...state, chambers: { ...state.chambers, A3: { ...a3, status: 'approved',
    checkInStatus: 'approved_local_not_checked_in', egress: { ...a3.egress!, payload: { store_dir: 'persisted',
      intake_ref: { artifact_id: 'intake' }, a3_result: { ingress_mode: 'OPERATOR_SUPPLIED_TEXT' } } } } } };
  assert.equal(canStartChamber(state, 'A4', { adapter }), true);
  assert.equal(canStartChamber({ ...state, a4ServerStatus: null }, 'A4', { adapter }), false);
  const started = beginChamberRun(state, 'A4', { moduleMeta: { moduleId: 'a4', moduleName: 'A4', moduleVersion: '1', executionMode: 'live_module' } });
  assert.equal(started.chambers.A4.status, 'running');
  const result = { runId: started.chambers.A4.activeRunId!, attemptNumber: 1, completedAt: new Date().toISOString(),
    artifactId: 'SUB-A4-test', artifactVersion: '1', schemaOrFormat: 'SCOUT_A4_SUBMISSION_v1' };
  const blocked = completeChamberRun(started, 'A4', { result: { ...result, payload: { a4_result: { status: 'BLOCKED' } },
    verification: { disposition: 'held', independentVerificationStatus: 'not_verified', receipt: null, blockers: ['verbatim failure'], checks: [] } } });
  assert.equal(getChamberStatusText(blocked, 'A4', adapter), 'Held — Verification defect');
  assert.equal(blocked.chambers.A4.lastError, 'verbatim failure');
  assert.equal(canApproveChamber(blocked, 'A4'), false);
  const ready = completeChamberRun(started, 'A4', { result: { ...result, payload: { a4_result: { status: 'READY_FOR_A5' } } } });
  assert.equal(ready.chambers.A4.status, 'awaiting_approval');
  assert.equal(canApproveChamber(ready, 'A4'), true);
  const approved = approveChamber(ready, 'A4');
  assert.equal(approved.chambers.A4.checkInStatus, 'approved_local_not_checked_in');
  assert.equal(approved.selectedChamberByFlow.A, 'A5');
  assert.equal(getChamberStatusText(approved, 'A5', null), 'Not connected');
  assert.equal(canStartChamber(approved, 'A5', { adapter: null }), false);
});


function runAndComplete(
  state: ReturnType<typeof createInitialState>,
  chamberId: Parameters<typeof beginChamberRun>[1],
  options?: { heldReason?: string }
) {
  const started = beginChamberRun(state, chamberId);
  return completeChamberRun(started, chamberId, options);
}

function admitTestPosting(state: ReturnType<typeof createInitialState>) {
  const drafted = updatePostingDraft(state, {
    title: SYNTHETIC_POSTING.title,
    organization: SYNTHETIC_POSTING.organization,
    location: SYNTHETIC_POSTING.location,
    compensation: SYNTHETIC_POSTING.compensation,
    postingText: SYNTHETIC_POSTING.segments.map((s) => s.text).join('\n'),
  });
  return admitSuppliedPosting(drafted);
}

test('fresh supplied_job session starts empty, disconnected, and does not bypass Scout until posting admitted', () => {
  const state = createInitialState('supplied_job');
  assert.equal(state.expandedFlow, 'B');
  assert.equal(state.selectedChamberByFlow.B, 'B1');
  assert.equal(state.admittedPosting, null);
  assert.equal(state.workbook.connectionStatus, 'disconnected');
  assert.equal(state.workbook.approvedInputVersion, 'None');
  assert.equal(state.workbook.latestApprovedCheckIn, 'None');
  assert.equal(state.workbook.controlLevers.length, 0);
  assert.equal(state.workbook.agentOperations.length, 0);
  assert.equal(getFlowSummary(state, 'A').isBypassed, false);
  assert.equal(state.chambers.A1.status, 'waiting');
  assert.equal(getChamberStatusText(state, 'B1'), 'Awaiting posting');
  assert.equal(canStartChamber(state, 'B1'), false);
  assert.equal(canAdmitPosting(state), false);
});

test('admitting a typed posting assigns a job ID, marks Scout bypassed, and requires corpus check for B1 Start', () => {
  let state = createInitialState('supplied_job');
  state = admitTestPosting(state);

  assert.ok(state.admittedPosting);
  assert.match(state.admittedPosting.jobId, /^JOB-/);
  assert.equal(getFlowSummary(state, 'A').isBypassed, true);
  assert.equal(getFlowSummary(state, 'A').label, 'Bypassed — operator supplied job');
  assert.equal(state.chambers.A1.status, 'bypassed');
  assert.match(state.workbook.approvedInputVersion, /^JOB-/);
  assert.match(state.workbook.latestApprovedCheckIn, /^Admitted JOB-/);
  assert.equal(getChamberStatusText(state, 'B1'), 'Awaiting corpus check');
  assert.equal(canStartChamber(state, 'B1'), false);

  // Disconnected Voyant leaves metadata empty and B1 unstartable
  state = setVoyantUrl(state, DEMO_VOYANT_URL);
  state = applyVoyantProbeResult(state, {
    reachable: false,
    corpusLabel: null,
    documentCount: null,
  });
  assert.equal(state.voyant.status, 'unreachable');
  assert.equal(state.voyant.documentCount, null);
  assert.equal(state.voyant.corpusLabel, null);
  assert.equal(getChamberStatusText(state, 'B1'), 'Awaiting corpus check');
  assert.equal(canStartChamber(state, 'B1'), false);

  // Reachable Voyant unlocks B1 Start and shows Ready to start
  state = applyVoyantProbeResult(state, {
    reachable: true,
    corpusLabel: 'test-corpus',
    documentCount: 18,
  });
  assert.equal(state.voyant.status, 'reachable');
  assert.equal(getChamberStatusText(state, 'B1'), 'Ready to start');
  assert.equal(canStartChamber(state, 'B1'), true);
});

test('fresh session clears prior posting and admission', () => {
  let state = admitTestPosting(createInitialState('supplied_job'));
  assert.ok(state.admittedPosting);

  const fresh = createInitialState('supplied_job');
  assert.equal(fresh.admittedPosting, null);
  assert.equal(fresh.workbook.approvedInputVersion, 'None');
  assert.equal(fresh.workbook.latestApprovedCheckIn, 'None');
  assert.equal(getFlowSummary(fresh, 'A').isBypassed, false);
});

test('B4 hold blocks B5 until disapproved, retried with reason, and approved', () => {
  let state = admitTestPosting(createInitialState('supplied_job'));
  state = setVoyantUrl(state, DEMO_VOYANT_URL);
  state = applyVoyantProbeResult(state, {
    reachable: true,
    corpusLabel: 'test-corpus',
    documentCount: 18,
  });

  state = approveChamber(runAndComplete(state, 'B1'), 'B1');
  assert.equal(state.selectedChamberByFlow.B, 'B2');
  assert.equal(state.chambers.B2.status, 'ready');

  state = approveChamber(runAndComplete(state, 'B2'), 'B2');
  state = approveChamber(runAndComplete(state, 'B3'), 'B3');
  assert.equal(state.selectedChamberByFlow.B, 'B4');

  state = runAndComplete(state, 'B4', { heldReason: 'Bad passage locator on BND-04' });
  assert.equal(state.chambers.B4.status, 'held');
  assert.equal(canApproveChamber(state, 'B4'), false);
  assert.equal(state.chambers.B5.status, 'waiting');
  assert.equal(canRetryChamber(state, 'B4'), false);

  state = openDisapproveBox(state, 'B4');
  state = updateDisapproveDraft(state, 'Relocate BND-04 to §3.4 lines 62-68');
  state = submitDisapproveReason(state, 'B4');
  assert.equal(state.chambers.B4.status, 'rejected');
  assert.equal(canRetryChamber(state, 'B4'), true);

  state = retryChamberWithReason(state, 'B4');
  state = completeChamberRun(state, 'B4');
  assert.equal(state.chambers.B4.usedCorrectedInput, true);
  assert.equal(state.chambers.B4.status, 'awaiting_approval');
  assert.equal(canRetryChamber(state, 'B4'), false);

  state = approveChamber(state, 'B4');
  assert.equal(state.selectedChamberByFlow.B, 'B5');
  assert.equal(state.chambers.B5.status, 'ready');

  state = approveChamber(runAndComplete(state, 'B5'), 'B5');
  assert.equal(state.expandedFlow, 'C');
  assert.equal(state.selectedChamberByFlow.C, 'C1');
  assert.equal(state.chambers.C1.status, 'ready');
});

test('hung run enables Retry and failed check-in preserves result for retry Approve', () => {
  let state = admitTestPosting(createInitialState('supplied_job'));
  state = setVoyantUrl(state, DEMO_VOYANT_URL);
  state = applyVoyantProbeResult(state, {
    reachable: true,
    corpusLabel: 'test-corpus',
    documentCount: 18,
  });

  state = beginChamberRun(state, 'B1');
  state = markChamberHung(state, 'B1');
  assert.equal(state.chambers.B1.status, 'hung');
  assert.equal(canRetryChamber(state, 'B1'), true);

  state = retryChamberWithReason(state, 'B1');
  state = completeChamberRun(state, 'B1');
  assert.equal(state.chambers.B1.status, 'awaiting_approval');
  assert.equal(state.chambers.B1.hasLocalPayload, true);

  state = failChamberCheckIn(state, 'B1');
  assert.equal(state.chambers.B1.status, 'checkin_failed');
  assert.equal(state.chambers.B1.hasLocalPayload, true);
  assert.equal(state.selectedChamberByFlow.B, 'B1');

  state = approveChamber(state, 'B1');
  assert.equal(state.chambers.B1.status, 'approved');
  assert.equal(state.selectedChamberByFlow.B, 'B2');
});

test('Start with Scout cauterizes A1/A2, opens blank A3 Manual Job Ingress, and advances approved A3 to unconnected A4', () => {
  let state = createInitialState('scout');
  assert.equal(state.expandedFlow, 'A');
  assert.equal(state.selectedChamberByFlow.A, 'A3');
  assert.equal(state.chambers.A1.status, 'bypassed');
  assert.equal(state.chambers.A2.status, 'bypassed');
  assert.equal(getChamberStatusText(state, 'A1'), 'Disconnected — Replaced by Manual Job Ingress');
  assert.equal(getChamberStatusText(state, 'A2'), 'Disconnected — Replaced by Manual Job Ingress');
  assert.equal(canStartChamber(state, 'A1', { adapter: null }), false);
  assert.equal(canStartChamber(state, 'A2', { adapter: null }), false);
  assert.equal(state.manualJobIngressDraft.rawPosting, '');
  assert.equal(canStartChamber(state, 'A3', { adapter: DEFAULT_MODULE_REGISTRY.A3 }), false);

  state = setA3ServerStatus(state, {
    ok: true,
    modulePresent: true,
    pythonExecutable: '/usr/local/bin/python3.12',
    pythonVersion: 'Python 3.12.16',
    pythonVersionInfo: [3, 12, 16],
    runtimeCompatible: true,
    runtimeError: null,
    declaredRuntime: 'Python 3.12.x standard library',
    defaultScoutNamespaceUuidAvailable: true,
    defaultScoutNamespaceUuid: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
    sourceIntegrity: {
      a3ScriptSha256: '31f425394060cd7ed4731c56729efbbebd31a1057fe33ca8dba6ae5eb580f503',
      a3ScriptMatched: true,
      commonScriptSha256: '3a48436ba0197d8a159b3d4ba9e2cc53b4d869cf527dd030c954f39a9fee1939',
      commonScriptMatched: true,
    },
    upstreamChambers: {
      A1: 'Disconnected (Manual Ingress)',
      A2: 'Disconnected (Manual Ingress)',
    },
    downstreamChamber: {
      A4: 'Not connected',
    },
  });
  assert.equal(getChamberStatusText(state, 'A3'), 'Awaiting manual job posting');
  assert.equal(canStartChamber(state, 'A3', { adapter: DEFAULT_MODULE_REGISTRY.A3 }), false);

  // Whitespace-only raw_posting keeps Start disabled
  state = updateManualJobIngressDraft(state, { rawPosting: '   \n\t ' });
  assert.equal(canStartChamber(state, 'A3', { adapter: DEFAULT_MODULE_REGISTRY.A3 }), false);

  state = updateManualJobIngressDraft(state, { rawPosting: 'Senior Engineer - Civic Grid' });
  assert.equal(getChamberStatusText(state, 'A3'), 'Ready to start');
  assert.equal(canStartChamber(state, 'A3', { adapter: DEFAULT_MODULE_REGISTRY.A3 }), true);

  // Incompatible Python runtime (e.g. 3.11.2) must block A3 Start
  const incompatibleState = setA3ServerStatus(state, {
    ...state.a3ServerStatus!,
    ok: false,
    pythonExecutable: '/usr/bin/python3',
    pythonVersion: 'Python 3.11.2',
    pythonVersionInfo: [3, 11, 2],
    runtimeCompatible: false,
    runtimeError: 'Incompatible Python runtime: expected Python 3.12.x, got Python 3.11.2',
  });
  assert.equal(canStartChamber(incompatibleState, 'A3', { adapter: DEFAULT_MODULE_REGISTRY.A3 }), false);

  // Approve A3 locally while shared library is disconnected -> retains local state without false check-in
  state = beginChamberRun(state, 'A3', {
    moduleMeta: {
      moduleId: 'a3.a3_evidence_processor',
      moduleName: 'MARA A3 Evidence Processor (Python)',
      moduleVersion: 'SCOUT_MANUAL_SUBMISSION_v1',
      executionMode: 'live_module',
    },
  });
  state = completeChamberRun(state, 'A3', {
    result: {
      artifactId: 'RCP-A3-test1234',
      artifactVersion: 'OPERATOR_SUPPLIED_TEXT (uuid1234)',
      schemaOrFormat: 'SCOUT_TRAVELING_ENVELOPE_v1',
      artifactLocation: '.mara_runtime/a_store/manual-test (staged downstairs — not approved)',
      payload: { ok: true },
    },
  });
  state = approveChamber(state, 'A3');
  assert.equal(state.chambers.A3.status, 'approved');
  assert.equal(state.chambers.A3.checkInStatus, 'approved_local_not_checked_in');
  assert.equal(state.chambers.A3.egress?.stagingStatus, 'approved_local');
  assert.match(state.chambers.A3.egress?.artifactLocation ?? '', /^\.mara_runtime\/a_store\/manual-test/);
  assert.doesNotMatch(state.chambers.A3.egress?.artifactLocation ?? '', /^Shared library/);
  assert.equal(state.workbook.latestApprovedCheckIn, 'None — shared library not connected');
  assert.match(state.workbook.agentOperations[0].receipt, /no check-in receipt/);
  assert.equal(state.expandedFlow, 'A');
  assert.equal(state.selectedChamberByFlow.A, 'A4');
  assert.equal(getChamberStatusText(state, 'A4', null), 'Not connected');
  assert.equal(canStartChamber(state, 'A4', { adapter: null }), false);

  const runId = state.chambers.A3.activeRunId!;
  const localPath = state.chambers.A3.egress?.artifactLocation;
  const upsideReceipt = { ok: true, checkedInShared: true, sharedLibraryPersisted: true,
    readBackVerified: true, storeRepo: 'digital-Alchemy-mcmg/mara-upstairs-store',
    remotePath: 'shared_library/sidecars/SC-fixture.json', commitSha: 'a'.repeat(40), sha256: 'b'.repeat(64) };
  assert.equal(recordA3UpstairsCheckIn(state, 'other-run', upsideReceipt), state);
  const disconnected = recordA3UpstairsCheckIn(state, runId, { ok: false, errorCode: 'UPSTAIRS_DISCONNECTED' });
  assert.match(disconnected.workbook.a3UpstairsStatus ?? '', /UNAVAILABLE.*UPSTAIRS_DISCONNECTED/);
  assert.equal(disconnected.chambers.A3.egress?.stagingStatus, 'approved_local');
  assert.equal(disconnected.chambers.A3.egress?.artifactLocation, localPath);
  assert.equal(disconnected.workbook.latestApprovedCheckIn, state.workbook.latestApprovedCheckIn);
  const mismatch = recordA3UpstairsCheckIn(state, runId, { ...upsideReceipt, readBackVerified: false, errorCode: 'READBACK_MISMATCH' });
  assert.match(mismatch.workbook.a3UpstairsStatus ?? '', /UNAVAILABLE.*READBACK_MISMATCH/);
  assert.equal(mismatch.chambers.A3.egress?.stagingStatus, 'approved_local');
  const confirmed = recordA3UpstairsCheckIn(state, runId, upsideReceipt);
  assert.equal(confirmed.chambers.A3.egress?.stagingStatus, 'checked_in_shared');
  assert.equal(confirmed.chambers.A3.egress?.artifactLocation, localPath);
  assert.match(confirmed.workbook.latestApprovedCheckIn, /SC-fixture/);
  assert.equal(canStartChamber(confirmed, 'A4', { adapter: null }), false);

  // Restarting Flow A keeps A1/A2 bypassed and resets to A3
  state = restartLeg(state, 'A');
  assert.equal(state.chambers.A1.status, 'bypassed');
  assert.equal(state.chambers.A2.status, 'bypassed');
  assert.equal(state.selectedChamberByFlow.A, 'A3');
  assert.equal(state.chambers.A3.status, 'ready');
});

test('universal module lifecycle tracks events, module-supplied progress, verification blockers, retry attempt history, and shared check-in', () => {
  let state = admitTestPosting(createInitialState('supplied_job'));
  state = setVoyantUrl(state, DEMO_VOYANT_URL);
  state = applyVoyantProbeResult(state, {
    reachable: true,
    corpusLabel: 'test-corpus',
    documentCount: 18,
  });

  // 1. Unconnected execution never claims module execution or stages fabricated payload
  const unconnectedRun = beginChamberRun(state, 'B1', { isRetry: false });
  assert.equal(unconnectedRun.chambers.B1.executionMode, 'unconnected');
  assert.equal(unconnectedRun.chambers.B1.processing.progress, null);
  const unconnectedDone = completeChamberRun(unconnectedRun, 'B1', { unconnected: true });
  assert.equal(unconnectedDone.chambers.B1.moduleExecuted, false);
  assert.equal(unconnectedDone.chambers.B1.hasLocalPayload, false);
  assert.equal(unconnectedDone.chambers.B1.egress, null);
  assert.equal(unconnectedDone.chambers.B1.verification, null);

  // 2. Connected live_module run streams events, progress, and returns verification blocker
  const liveModuleMeta = {
    moduleId: 'mara-b1-decoupler',
    moduleName: 'MARA B1 Decoupler',
    moduleVersion: '2.1.0',
    executionMode: 'live_module' as const,
  };
  let liveState = beginChamberRun(state, 'B1', { isRetry: false, moduleMeta: liveModuleMeta });
  const run1Id = liveState.chambers.B1.activeRunId!;
  assert.equal(liveState.chambers.B1.executionMode, 'live_module');
  assert.equal(liveState.chambers.B1.attemptHistory.length, 1);
  assert.equal(liveState.chambers.B1.processing.progress, null);

  liveState = recordChamberExecutionEvent(liveState, 'B1', run1Id, {
    level: 'info',
    stage: 'segmenting',
    message: 'Parsing clauses from admitted posting',
  });
  liveState = updateChamberProgress(liveState, 'B1', run1Id, {
    stage: 'segmenting',
    percent: 50,
    completedUnits: 2,
    totalUnits: 4,
    message: 'Processed 2 of 4 sections',
  });
  assert.equal(liveState.chambers.B1.processing.currentStage, 'segmenting');
  assert.equal(liveState.chambers.B1.processing.progress?.percent, 50);

  // Execution returns output, but verification has a blocker -> execution success != verification success
  liveState = completeChamberRun(liveState, 'B1', {
    runId: run1Id,
    result: {
      artifactId: 'ART-B1-01',
      artifactVersion: 'v1.0-draft',
      schemaOrFormat: 'mara.b1.clauses',
      payload: { clauses: ['C-01'] },
      humanPreview: { kind: 'text', text: 'Clause C-01' },
      verification: {
        disposition: 'held',
        independentVerificationStatus: 'failed',
        receipt: 'VER-01',
        blockers: ['Missing clause coverage on paragraph 2'],
        checks: [
          {
            id: 'chk-1',
            label: 'Clause coverage',
            expected: '2 paragraphs covered',
            observed: '1 paragraph covered',
            evidence: 'seg-2 omitted',
            status: 'fail',
          },
        ],
      },
    },
  });

  assert.equal(liveState.chambers.B1.moduleExecuted, true);
  assert.equal(liveState.chambers.B1.status, 'held');
  assert.equal(liveState.chambers.B1.egress?.stagingStatus, 'staged_local');
  assert.equal(canApproveChamber(liveState, 'B1'), false);

  // Disapprove + Retry preserves attempt #1 history and creates attempt #2
  liveState = openDisapproveBox(liveState, 'B1');
  liveState = updateDisapproveDraft(liveState, 'Include paragraph 2');
  liveState = submitDisapproveReason(liveState, 'B1');
  assert.equal(liveState.chambers.B1.attemptHistory[0].operatorDisposition, 'disapproved');

  liveState = retryChamberWithReason(liveState, 'B1', { moduleMeta: liveModuleMeta });
  const run2Id = liveState.chambers.B1.activeRunId!;
  assert.notEqual(run2Id, run1Id);
  assert.equal(liveState.chambers.B1.attemptHistory.length, 2);
  assert.equal(liveState.chambers.B1.attemptHistory[0].operatorDisposition, 'disapproved');
  assert.equal(liveState.chambers.B1.attemptHistory[1].isRetry, true);

  liveState = completeChamberRun(liveState, 'B1', {
    runId: run2Id,
    result: {
      artifactId: 'ART-B1-02',
      artifactVersion: 'v2.0',
      schemaOrFormat: 'mara.b1.clauses',
      payload: { clauses: ['C-01', 'C-02'] },
      verification: {
        disposition: 'verified',
        independentVerificationStatus: 'verified',
        receipt: 'VER-02',
        blockers: [],
        checks: [],
      },
    },
  });
  assert.equal(canApproveChamber(liveState, 'B1'), true);
  assert.equal(liveState.chambers.B1.egress?.stagingStatus, 'staged_local');

  // Approve with disconnected workbook retains local approval only (no false shared-library check-in)
  liveState = approveChamber(liveState, 'B1');
  assert.equal(liveState.chambers.B1.status, 'approved');
  assert.equal(liveState.chambers.B1.egress?.stagingStatus, 'approved_local');
  assert.equal(liveState.chambers.B1.checkInStatus, 'approved_local_not_checked_in');
  assert.equal(liveState.chambers.B1.attemptHistory[1].operatorDisposition, 'approved');
  assert.equal(liveState.chambers.B2.status, 'ready');
  assert.match(liveState.workbook.agentOperations[0].receipt, /no check-in receipt/);

  // Only connected workbook + verified persistence + read-back proof promotes to checked_in_shared
  const connectedState = {
    ...liveState,
    workbook: { ...liveState.workbook, connectionStatus: 'connected' as const },
    chambers: {
      ...liveState.chambers,
      B2: {
        ...liveState.chambers.B2,
        status: 'awaiting_approval' as const,
        moduleExecuted: true,
        hasLocalPayload: true,
        egress: {
          artifactId: 'ART-B2-01',
          artifactVersion: 'v1.0',
          schemaOrFormat: 'mara.b2',
          payload: { ok: true },
          humanPreview: null,
          artifactLocation: 'Local inspection workspace (unapproved)',
          stagingStatus: 'staged_local' as const,
          provenance: null,
          downstreamDestination: 'B3',
        },
      },
    },
  };
  const checkedInState = approveChamber(connectedState, 'B2', new Date(), {
    propagation: {
      ok: true,
      sharedLibraryPersisted: true,
      readBackVerified: true,
      sharedLibraryReceiptId: 'SL-RCP-9001',
      sharedLibraryLocation: 'shared://mara/B2/ART-B2-01',
    },
  });
  assert.equal(checkedInState.chambers.B2.egress?.stagingStatus, 'checked_in_shared');
  assert.equal(checkedInState.chambers.B2.checkInStatus, 'checked_in');
  assert.equal(checkedInState.chambers.B2.egress?.artifactLocation, 'shared://mara/B2/ART-B2-01');
  assert.match(checkedInState.workbook.latestApprovedCheckIn, /SL-RCP-9001/);
});

test('A3 submission preserves verbatim raw_posting, carries null omitted fields, reuses prior_a3_ref on Retry, and keeps A4-C5 disabled', () => {
  let state = createInitialState('scout');
  state = setA3ServerStatus(state, {
    ok: true,
    modulePresent: true,
    pythonExecutable: '/usr/local/bin/python3.12',
    pythonVersion: 'Python 3.12.16',
    pythonVersionInfo: [3, 12, 16],
    runtimeCompatible: true,
    runtimeError: null,
    declaredRuntime: 'Python 3.12.x standard library',
    defaultScoutNamespaceUuidAvailable: true,
    defaultScoutNamespaceUuid: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
    sourceIntegrity: {
      a3ScriptSha256: '31f425394060cd7ed4731c56729efbbebd31a1057fe33ca8dba6ae5eb580f503',
      a3ScriptMatched: true,
      commonScriptSha256: '3a48436ba0197d8a159b3d4ba9e2cc53b4d869cf527dd030c954f39a9fee1939',
      commonScriptMatched: true,
    },
    upstreamChambers: {
      A1: 'Disconnected (Manual Ingress)',
      A2: 'Disconnected (Manual Ingress)',
    },
    downstreamChamber: {
      A4: 'Not connected',
    },
  });

  const verbatimText = '  Line 1 preserved  \nLine 2 preserved  ';
  state = updateManualJobIngressDraft(state, { rawPosting: verbatimText });

  const sub1 = buildChamberInputSubmission(state, 'A3', { adapter: DEFAULT_MODULE_REGISTRY.A3 });
  const payload1 = sub1.payload as Record<string, unknown>;
  assert.equal(payload1.raw_posting, verbatimText);
  assert.equal(payload1.company, null);
  assert.equal(payload1.title, null);
  assert.equal(payload1.location, null);
  assert.equal(payload1.pay, null);
  assert.equal(payload1.source_url, null);
  assert.equal(
    sub1.validationResults.some((v) => v.message.includes('A1 Disk & A2 Retrieval Bypassed (null — not forged)')),
    true
  );

  // Verify A4-C5 have Start disabled when unconnected
  for (const id of ['A4', 'A5', 'B1', 'B2', 'B3', 'B4', 'B5', 'C1', 'C2', 'C3', 'C4', 'C5'] as const) {
    assert.equal(canStartChamber(state, id, { adapter: null }), false);
  }
});
