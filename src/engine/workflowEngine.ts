import { CHAMBER_DEFINITIONS, FLOW_DEFINITIONS } from '../data/workflowStructure';
import {
  AdmittedPosting,
  ChamberId,
  ChamberRuntime,
  ChamberStatus,
  EntryMode,
  FlowId,
  InspectionTab,
  PostingIntakeDraft,
  ScoutSearchCriteria,
  VoyantProbeResult,
  WorkflowState,
} from '../types/mara';

export const ALL_CHAMBER_IDS: ChamberId[] = [
  'A1', 'A2', 'A3', 'A4', 'A5',
  'B1', 'B2', 'B3', 'B4', 'B5',
  'C1', 'C2', 'C3', 'C4', 'C5',
];

function formatUtcTimestamp(date: Date = new Date()): string {
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} UTC`;
}

function makeChamberRuntime(id: ChamberId, status: ChamberStatus): ChamberRuntime {
  return {
    id,
    status,
    runCount: 0,
    usedCorrectedInput: false,
    hasLocalPayload: false,
    rejectionReason: '',
    rejectionHistory: [],
    approvedVersion: status === 'bypassed' ? 'Operator-supplied' : null,
    lastError: null,
  };
}

export function createInitialState(entryMode: EntryMode = 'supplied_job'): WorkflowState {
  const chambers = {} as Record<ChamberId, ChamberRuntime>;
  for (const id of ALL_CHAMBER_IDS) {
    if (entryMode === 'scout' && id === 'A1') {
      chambers[id] = makeChamberRuntime(id, 'ready');
    } else if (entryMode === 'supplied_job' && id === 'B1') {
      chambers[id] = makeChamberRuntime(id, 'ready');
    } else {
      chambers[id] = makeChamberRuntime(id, 'waiting');
    }
  }

  const isSupplied = entryMode === 'supplied_job';

  return {
    entryMode,
    expandedFlow: isSupplied ? 'B' : 'A',
    selectedChamberByFlow: {
      A: 'A1',
      B: 'B1',
      C: 'C1',
    },
    activeTab: 'work',
    chambers,
    postingDraft: {
      title: '',
      organization: '',
      location: '',
      compensation: '',
      postingText: '',
    },
    admittedPosting: null,
    scoutCriteria: {
      targetTitles: '',
      locations: '',
      sourceBoards: '',
      exclusions: '',
      maxAgeDays: '',
    },
    voyant: {
      url: '',
      status: 'unverified',
      checkedAt: null,
      corpusLabel: null,
      documentCount: null,
    },
    disapproveDraft: '',
    isDisapproveOpen: false,
    workbook: {
      connectionStatus: 'disconnected',
      currentGate: isSupplied ? 'B1' : 'A1',
      approvedInputVersion: 'None',
      runnerStatus: 'Idle',
      latestApprovedCheckIn: 'None',
      controlLevers: [],
      agentOperations: [],
    },
    clockTick: 1,
  };
}

export function getActiveChamberId(state: WorkflowState): ChamberId {
  return state.selectedChamberByFlow[state.expandedFlow];
}

export function isJobAvailableForB1(state: WorkflowState): boolean {
  return (
    (state.entryMode === 'supplied_job' && state.admittedPosting !== null) ||
    state.chambers.A5.status === 'approved'
  );
}

export function hasScoutCriteria(state: WorkflowState): boolean {
  const c = state.scoutCriteria;
  return (
    c.targetTitles.trim().length > 0 ||
    c.locations.trim().length > 0 ||
    c.sourceBoards.trim().length > 0 ||
    c.exclusions.trim().length > 0 ||
    c.maxAgeDays.trim().length > 0
  );
}

export function canAdmitPosting(state: WorkflowState): boolean {
  if (state.entryMode !== 'supplied_job') return false;
  const d = state.postingDraft;
  return (
    d.title.trim().length > 0 &&
    d.organization.trim().length > 0 &&
    d.postingText.trim().length > 0
  );
}

export function canStartChamber(state: WorkflowState, chamberId: ChamberId): boolean {
  const ch = state.chambers[chamberId];
  if (ch.status !== 'ready') return false;
  if (chamberId === 'A1') {
    return hasScoutCriteria(state);
  }
  if (chamberId === 'B1') {
    return state.voyant.status === 'reachable' && isJobAvailableForB1(state);
  }
  return true;
}

export function canRetryChamber(state: WorkflowState, chamberId: ChamberId): boolean {
  const ch = state.chambers[chamberId];
  if (ch.status === 'hung') return true;
  if (ch.status === 'rejected' && ch.rejectionReason.trim().length > 0) return true;
  if (
    state.isDisapproveOpen &&
    (ch.status === 'awaiting_approval' || ch.status === 'held' || ch.status === 'rejected') &&
    state.disapproveDraft.trim().length > 0
  ) {
    return true;
  }
  return false;
}

export function canApproveChamber(state: WorkflowState, chamberId: ChamberId): boolean {
  const ch = state.chambers[chamberId];
  return ch.status === 'awaiting_approval' || ch.status === 'checkin_failed';
}

export function canDisapproveChamber(state: WorkflowState, chamberId: ChamberId): boolean {
  const ch = state.chambers[chamberId];
  return ch.status === 'awaiting_approval' || ch.status === 'held' || ch.status === 'checkin_failed';
}

export function getFlowSummary(state: WorkflowState, flowId: FlowId): {
  approvedCount: number;
  totalCount: number;
  label: string;
  hasHold: boolean;
  isBypassed: boolean;
} {
  const def = FLOW_DEFINITIONS.find((f) => f.id === flowId)!;
  if (flowId === 'A' && state.entryMode === 'supplied_job' && state.admittedPosting !== null) {
    return {
      approvedCount: 0,
      totalCount: 5,
      label: 'Bypassed — operator supplied job',
      hasHold: false,
      isBypassed: true,
    };
  }

  const runtimes = def.chambers.map((id) => state.chambers[id]);
  const approvedCount = runtimes.filter((c) => c.status === 'approved').length;
  const heldChamber = runtimes.find(
    (c) => c.status === 'held' || c.status === 'hung' || c.status === 'rejected' || c.status === 'checkin_failed'
  );
  const activeChamber = runtimes.find(
    (c) => c.status === 'awaiting_approval' || c.status === 'running' || c.status === 'ready'
  );

  let label = `${approvedCount}/5 approved`;
  if (approvedCount === 5) {
    label = '5/5 approved';
  } else if (heldChamber) {
    label = `${approvedCount}/5 approved · Hold at ${heldChamber.id}`;
  } else if (activeChamber) {
    label = `${approvedCount}/5 approved · At ${activeChamber.id}`;
  }

  return {
    approvedCount,
    totalCount: 5,
    label,
    hasHold: Boolean(heldChamber),
    isBypassed: false,
  };
}

export function getStatusLabel(status: ChamberStatus): string {
  switch (status) {
    case 'waiting':
      return 'Waiting';
    case 'ready':
      return 'Ready to start';
    case 'running':
      return 'Running';
    case 'hung':
      return 'Hung — Retry enabled';
    case 'awaiting_approval':
      return 'Awaiting approval';
    case 'held':
      return 'Held — Verification defect';
    case 'rejected':
      return 'Disapproved — Local hold';
    case 'checkin_failed':
      return 'Check-in failed';
    case 'approved':
      return 'Approved';
    case 'bypassed':
      return 'Bypassed';
  }
}

export function getChamberStatusText(state: WorkflowState, chamberId: ChamberId): string {
  const runtime = state.chambers[chamberId];
  if (runtime.status === 'ready') {
    if (chamberId === 'B1') {
      if (!isJobAvailableForB1(state)) {
        return 'Awaiting posting';
      }
      if (state.voyant.status !== 'reachable') {
        return 'Awaiting corpus check';
      }
      return 'Ready to start';
    }
    if (chamberId === 'A1' && !hasScoutCriteria(state)) {
      return 'Awaiting search criteria';
    }
  }
  return getStatusLabel(runtime.status);
}

export function updatePostingDraft(
  state: WorkflowState,
  patch: Partial<PostingIntakeDraft>
): WorkflowState {
  return {
    ...state,
    postingDraft: {
      ...state.postingDraft,
      ...patch,
    },
  };
}

export function admitSuppliedPosting(
  state: WorkflowState,
  now: Date = new Date()
): WorkflowState {
  if (!canAdmitPosting(state)) return state;

  const d = state.postingDraft;
  const timestamp = formatUtcTimestamp(now);
  const datePart = now.toISOString().slice(2, 10).replace(/-/g, '');
  const seq = String(state.clockTick).padStart(2, '0');
  const jobId = `JOB-${datePart}-${seq}`;

  const lines = d.postingText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const admittedPosting: AdmittedPosting = {
    jobId,
    title: d.title.trim(),
    organization: d.organization.trim(),
    location: d.location.trim(),
    compensation: d.compensation.trim(),
    admittedAt: `${now.toISOString().slice(0, 10)} ${timestamp}`,
    segments: lines.map((line, index) => ({
      id: `seg-${index + 1}`,
      section: 'Submitted posting',
      text: line,
    })),
  };

  const updatedChambers = { ...state.chambers };
  for (const id of FLOW_DEFINITIONS[0].chambers) {
    updatedChambers[id] = makeChamberRuntime(id, 'bypassed');
  }
  updatedChambers.B1 = makeChamberRuntime('B1', 'ready');

  return {
    ...state,
    clockTick: state.clockTick + 1,
    chambers: updatedChambers,
    admittedPosting,
    postingDraft: {
      title: '',
      organization: '',
      location: '',
      compensation: '',
      postingText: '',
    },
    workbook: {
      ...state.workbook,
      currentGate: 'B1',
      approvedInputVersion: `${jobId} (Supplied)`,
      latestApprovedCheckIn: `Admitted ${jobId} -> B1 at ${timestamp}`,
      controlLevers: [
        {
          id: `CL-${state.clockTick}`,
          timestamp,
          chamberId: 'B1',
          action: `Admitted supplied posting ${jobId}`,
          gateStatus: state.voyant.status === 'reachable' ? 'B1 ready to start' : 'B1 awaiting corpus check',
          version: jobId,
        },
        ...state.workbook.controlLevers,
      ],
      agentOperations: [
        {
          id: `AO-${state.clockTick}`,
          timestamp,
          chamberId: 'B1',
          runner: 'operator-intake',
          receipt: `Posting ${jobId} staged for B1`,
          payloadLocation: 'Local inspection area',
        },
        ...state.workbook.agentOperations,
      ],
    },
  };
}

export function updateScoutCriteria(
  state: WorkflowState,
  patch: Partial<ScoutSearchCriteria>
): WorkflowState {
  return {
    ...state,
    scoutCriteria: {
      ...state.scoutCriteria,
      ...patch,
    },
  };
}

export function setVoyantUrl(state: WorkflowState, url: string): WorkflowState {
  return {
    ...state,
    voyant: {
      ...state.voyant,
      url,
      status: 'unverified',
      checkedAt: null,
      corpusLabel: null,
      documentCount: null,
    },
  };
}

export function isValidVoyantUrl(url: string): boolean {
  const trimmed = url.trim();
  return /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(trimmed);
}

export function beginVoyantPing(state: WorkflowState): WorkflowState {
  return {
    ...state,
    voyant: {
      ...state.voyant,
      status: 'checking',
      checkedAt: null,
      corpusLabel: null,
      documentCount: null,
    },
  };
}

export function applyVoyantProbeResult(
  state: WorkflowState,
  probe: VoyantProbeResult,
  now: Date = new Date()
): WorkflowState {
  const trimmed = state.voyant.url.trim();
  const timestamp = formatUtcTimestamp(now);

  if (!probe.reachable) {
    return {
      ...state,
      clockTick: state.clockTick + 1,
      voyant: {
        url: trimmed,
        status: 'unreachable',
        checkedAt: timestamp,
        corpusLabel: null,
        documentCount: null,
      },
    };
  }

  return {
    ...state,
    clockTick: state.clockTick + 1,
    voyant: {
      url: trimmed,
      status: 'reachable',
      checkedAt: timestamp,
      corpusLabel: probe.corpusLabel,
      documentCount: probe.documentCount,
    },
    workbook: {
      ...state.workbook,
      controlLevers: [
        {
          id: `CL-${state.clockTick}`,
          timestamp,
          chamberId: 'B1',
          action: 'Voyant corpus verified Reachable',
          gateStatus: isJobAvailableForB1(state) ? 'B1 ready to start' : 'B1 awaiting posting',
          version: state.workbook.approvedInputVersion,
        },
        ...state.workbook.controlLevers,
      ],
    },
  };
}

export function selectFlow(state: WorkflowState, flowId: FlowId): WorkflowState {
  return {
    ...state,
    expandedFlow: flowId,
    isDisapproveOpen: false,
    disapproveDraft: '',
  };
}

export function selectChamber(state: WorkflowState, chamberId: ChamberId): WorkflowState {
  const flow = CHAMBER_DEFINITIONS[chamberId].flow;
  return {
    ...state,
    expandedFlow: flow,
    selectedChamberByFlow: {
      ...state.selectedChamberByFlow,
      [flow]: chamberId,
    },
    activeTab: 'work',
    isDisapproveOpen: false,
    disapproveDraft: state.chambers[chamberId].rejectionReason,
  };
}

export function setInspectionTab(state: WorkflowState, tab: InspectionTab): WorkflowState {
  return { ...state, activeTab: tab };
}

export function beginChamberRun(
  state: WorkflowState,
  chamberId: ChamberId,
  options?: { isRetry?: boolean },
  now: Date = new Date()
): WorkflowState {
  const isRetry = Boolean(options?.isRetry);
  const current = state.chambers[chamberId];
  if (!isRetry && !canStartChamber(state, chamberId)) {
    return state;
  }
  if (isRetry && !canRetryChamber(state, chamberId)) {
    return state;
  }

  const timestamp = formatUtcTimestamp(now);
  const nextUsedCorrected =
    chamberId === 'B4' && isRetry && current.status === 'rejected'
      ? true
      : current.usedCorrectedInput;

  const def = CHAMBER_DEFINITIONS[chamberId];

  return {
    ...state,
    clockTick: state.clockTick + 1,
    isDisapproveOpen: false,
    disapproveDraft: isRetry ? '' : state.disapproveDraft,
    chambers: {
      ...state.chambers,
      [chamberId]: {
        ...current,
        status: 'running',
        runCount: current.runCount + 1,
        usedCorrectedInput: nextUsedCorrected,
        lastError: null,
      },
    },
    workbook: {
      ...state.workbook,
      runnerStatus: `Running ${chamberId}`,
      controlLevers: [
        {
          id: `CL-${state.clockTick}`,
          timestamp,
          chamberId,
          action: isRetry
            ? `Operator triggered Retry on ${chamberId}`
            : `Checked out ${def.inputLabel} -> Start ${chamberId}`,
          gateStatus: `${chamberId} dispatched (awaiting inspection)`,
          version: state.workbook.approvedInputVersion,
        },
        ...state.workbook.controlLevers,
      ],
      agentOperations: [
        {
          id: `AO-${state.clockTick}`,
          timestamp,
          chamberId,
          runner: `mara-runner-${def.flow.toLowerCase()}-${chamberId.toLowerCase()}`,
          receipt: isRetry ? 'Retry dispatched with updated input' : 'Runner dispatched',
          payloadLocation: 'Pending',
        },
        ...state.workbook.agentOperations,
      ],
    },
  };
}

export function markChamberHung(
  state: WorkflowState,
  chamberId: ChamberId,
  errorMessage: string = 'Runner heartbeat timed out — execution hung. Retry is now enabled.',
  now: Date = new Date()
): WorkflowState {
  const current = state.chambers[chamberId];
  if (current.status !== 'running') return state;
  const timestamp = formatUtcTimestamp(now);
  const def = CHAMBER_DEFINITIONS[chamberId];

  return {
    ...state,
    clockTick: state.clockTick + 1,
    chambers: {
      ...state.chambers,
      [chamberId]: {
        ...current,
        status: 'hung',
        lastError: errorMessage,
      },
    },
    workbook: {
      ...state.workbook,
      runnerStatus: `Hung at ${chamberId}`,
      agentOperations: [
        {
          id: `AO-${state.clockTick}`,
          timestamp,
          chamberId,
          runner: `mara-runner-${def.flow.toLowerCase()}-${chamberId.toLowerCase()}`,
          receipt: 'Dispatch stalled (heartbeat timeout)',
          payloadLocation: 'Pending',
        },
        ...state.workbook.agentOperations,
      ],
    },
  };
}

export function completeChamberRun(
  state: WorkflowState,
  chamberId: ChamberId,
  options?: { heldReason?: string },
  now: Date = new Date()
): WorkflowState {
  const current = state.chambers[chamberId];
  if (current.status !== 'running') {
    return state;
  }

  const timestamp = formatUtcTimestamp(now);
  const def = CHAMBER_DEFINITIONS[chamberId];
  const isHeld = Boolean(options?.heldReason);
  const nextStatus: ChamberStatus = isHeld ? 'held' : 'awaiting_approval';

  return {
    ...state,
    clockTick: state.clockTick + 1,
    chambers: {
      ...state.chambers,
      [chamberId]: {
        ...current,
        status: nextStatus,
        hasLocalPayload: true,
        lastError: options?.heldReason ?? null,
      },
    },
    workbook: {
      ...state.workbook,
      runnerStatus: isHeld
        ? `Assignment completed (${chamberId} held)`
        : `Assignment completed (${chamberId} ready for review)`,
      agentOperations: [
        {
          id: `AO-${state.clockTick}`,
          timestamp,
          chamberId,
          runner: `mara-runner-${def.flow.toLowerCase()}-${chamberId.toLowerCase()}`,
          receipt: 'Assignment completed',
          payloadLocation: 'Local inspection area',
        },
        ...state.workbook.agentOperations,
      ],
    },
  };
}

export function openDisapproveBox(state: WorkflowState, chamberId: ChamberId): WorkflowState {
  if (!canDisapproveChamber(state, chamberId)) return state;
  return {
    ...state,
    isDisapproveOpen: true,
    disapproveDraft: state.chambers[chamberId].rejectionReason,
  };
}

export function updateDisapproveDraft(state: WorkflowState, text: string): WorkflowState {
  return {
    ...state,
    disapproveDraft: text,
  };
}

export function submitDisapproveReason(
  state: WorkflowState,
  chamberId: ChamberId,
  now: Date = new Date()
): WorkflowState {
  const reason = state.disapproveDraft.trim();
  if (!reason) return state;
  const current = state.chambers[chamberId];
  const timestamp = formatUtcTimestamp(now);

  return {
    ...state,
    clockTick: state.clockTick + 1,
    chambers: {
      ...state.chambers,
      [chamberId]: {
        ...current,
        status: 'rejected',
        rejectionReason: reason,
        rejectionHistory: [
          ...current.rejectionHistory,
          { attempt: current.runCount, reason, timestamp },
        ],
      },
    },
    workbook: {
      ...state.workbook,
      runnerStatus: `Disapproved at ${chamberId} (local note)`,
      controlLevers: [
        {
          id: `CL-${state.clockTick}`,
          timestamp,
          chamberId,
          action: `Disapproved ${chamberId} (rejection note kept local)`,
          gateStatus: `${chamberId} held locally`,
          version: state.workbook.approvedInputVersion,
        },
        ...state.workbook.controlLevers,
      ],
    },
  };
}

export function retryChamberWithReason(state: WorkflowState, chamberId: ChamberId): WorkflowState {
  const current = state.chambers[chamberId];
  let prepared = state;
  if (current.status !== 'hung' && current.status !== 'rejected') {
    if (state.disapproveDraft.trim().length === 0) return state;
    prepared = submitDisapproveReason(state, chamberId);
  }
  return beginChamberRun(prepared, chamberId, { isRetry: true });
}

export function restartLeg(
  state: WorkflowState,
  flowId: FlowId,
  now: Date = new Date()
): WorkflowState {
  const flowDef = FLOW_DEFINITIONS.find((f) => f.id === flowId)!;
  const firstChamber = flowDef.chambers[0];
  const timestamp = formatUtcTimestamp(now);
  const updatedChambers = { ...state.chambers };

  for (const id of flowDef.chambers) {
    updatedChambers[id] = makeChamberRuntime(id, id === firstChamber ? 'ready' : 'waiting');
  }

  if (flowId === 'A') {
    for (const id of [...FLOW_DEFINITIONS[1].chambers, ...FLOW_DEFINITIONS[2].chambers]) {
      updatedChambers[id] = makeChamberRuntime(id, 'waiting');
    }
  } else if (flowId === 'B') {
    for (const id of FLOW_DEFINITIONS[2].chambers) {
      updatedChambers[id] = makeChamberRuntime(id, 'waiting');
    }
  }

  return {
    ...state,
    clockTick: state.clockTick + 1,
    expandedFlow: flowId,
    selectedChamberByFlow: {
      ...state.selectedChamberByFlow,
      [flowId]: firstChamber,
    },
    activeTab: 'work',
    isDisapproveOpen: false,
    disapproveDraft: '',
    chambers: updatedChambers,
    workbook: {
      ...state.workbook,
      currentGate: firstChamber,
      runnerStatus: `Leg ${flowId} restarted at ${firstChamber}`,
      controlLevers: [
        {
          id: `CL-${state.clockTick}`,
          timestamp,
          chamberId: firstChamber,
          action: `Restarted Flow ${flowId} leg -> ${firstChamber}`,
          gateStatus:
            flowId === 'B' && !isJobAvailableForB1(state)
              ? 'B1 awaiting posting'
              : `${firstChamber} awaiting check`,
          version: state.workbook.approvedInputVersion,
        },
        ...state.workbook.controlLevers,
      ],
    },
  };
}

export function failChamberCheckIn(
  state: WorkflowState,
  chamberId: ChamberId,
  errorMessage: string = 'Check-in failed. Inspected result remains on screen; retry Approve without rerunning.',
  now: Date = new Date()
): WorkflowState {
  if (!canApproveChamber(state, chamberId)) return state;
  const current = state.chambers[chamberId];
  const timestamp = formatUtcTimestamp(now);

  return {
    ...state,
    clockTick: state.clockTick + 1,
    chambers: {
      ...state.chambers,
      [chamberId]: {
        ...current,
        status: 'checkin_failed',
        lastError: errorMessage,
      },
    },
    workbook: {
      ...state.workbook,
      runnerStatus: `Check-in failed at ${chamberId}`,
      controlLevers: [
        {
          id: `CL-${state.clockTick}`,
          timestamp,
          chamberId,
          action: `Approve attempted on ${chamberId} — check-in failed`,
          gateStatus: `${chamberId} unadvanced`,
          version: state.workbook.approvedInputVersion,
        },
        ...state.workbook.controlLevers,
      ],
    },
  };
}

export function approveChamber(
  state: WorkflowState,
  chamberId: ChamberId,
  now: Date = new Date()
): WorkflowState {
  if (!canApproveChamber(state, chamberId)) {
    return state;
  }

  const current = state.chambers[chamberId];
  const timestamp = formatUtcTimestamp(now);
  const def = CHAMBER_DEFINITIONS[chamberId];

  const version = current.usedCorrectedInput
    ? `v${current.runCount}.1-verified`
    : `v${Math.max(1, current.runCount)}.0`;
  const idx = ALL_CHAMBER_IDS.indexOf(chamberId);
  const nextChamberId = idx >= 0 && idx < ALL_CHAMBER_IDS.length - 1 ? ALL_CHAMBER_IDS[idx + 1] : null;

  const updatedChambers: Record<ChamberId, ChamberRuntime> = {
    ...state.chambers,
    [chamberId]: {
      ...current,
      status: 'approved',
      approvedVersion: version,
      lastError: null,
    },
  };

  let nextExpandedFlow = state.expandedFlow;
  const nextSelected = { ...state.selectedChamberByFlow };

  if (nextChamberId) {
    const nextFlow = CHAMBER_DEFINITIONS[nextChamberId].flow;
    if (updatedChambers[nextChamberId].status === 'waiting') {
      updatedChambers[nextChamberId] = {
        ...updatedChambers[nextChamberId],
        status: 'ready',
      };
    }
    nextExpandedFlow = nextFlow;
    nextSelected[nextFlow] = nextChamberId;
  }

  return {
    ...state,
    clockTick: state.clockTick + 1,
    expandedFlow: nextExpandedFlow,
    selectedChamberByFlow: nextSelected,
    activeTab: 'work',
    isDisapproveOpen: false,
    disapproveDraft: '',
    chambers: updatedChambers,
    workbook: {
      ...state.workbook,
      currentGate: nextChamberId ?? chamberId,
      approvedInputVersion: `${chamberId} ${version}`,
      runnerStatus: nextChamberId ? `Idle — ${nextChamberId} ready` : 'Flow C released',
      latestApprovedCheckIn: `${chamberId} ${def.name} (${version}) at ${timestamp}`,
      controlLevers: [
        {
          id: `CL-${state.clockTick}`,
          timestamp,
          chamberId,
          action: `Approved ${chamberId} (${def.outputLabel})`,
          gateStatus: nextChamberId ? `Advanced gate -> ${nextChamberId}` : 'C5 Released',
          version,
        },
        ...state.workbook.controlLevers,
      ],
      agentOperations: [
        {
          id: `AO-${state.clockTick}`,
          timestamp,
          chamberId,
          runner: `mara-runner-${def.flow.toLowerCase()}-${chamberId.toLowerCase()}`,
          receipt: `Checked in (${version})`,
          payloadLocation: 'Shared library',
        },
        ...state.workbook.agentOperations,
      ],
    },
  };
}
