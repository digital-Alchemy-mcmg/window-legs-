import { CHAMBER_DEFINITIONS } from '../../data/workflowStructure';
import { getChamberStatusText } from '../../engine/workflowEngine';
import { ChamberId, ChamberRuntime, InspectionTab, WorkflowState } from '../../types/mara';

interface SecondaryTabViewsProps {
  state: WorkflowState;
  chamberId: ChamberId;
  runtime: ChamberRuntime;
  tab: Exclude<InspectionTab, 'work'>;
}

export function SecondaryTabViews({ state, chamberId, runtime, tab }: SecondaryTabViewsProps) {
  const def = CHAMBER_DEFINITIONS[chamberId];
  const isWorkbookConnected = state.workbook.connectionStatus === 'connected';
  const statusText = getChamberStatusText(state, chamberId);

  if (tab === 'ingress') {
    const hasAdmittedJob = state.admittedPosting !== null;
    const sourceText =
      chamberId === 'A1'
        ? 'Operator search setup'
        : chamberId === 'B1'
        ? hasAdmittedJob
          ? `Admitted posting ${state.admittedPosting!.jobId}`
          : 'None'
        : isWorkbookConnected
        ? 'Shared library check-in'
        : 'Not connected';

    return (
      <div className="rounded-lg border border-slate-300 bg-white p-5 shadow-xs">
        <h3 className="text-[15px] font-semibold text-slate-950">Ingress</h3>
        <p className="mt-1 text-[13px] text-slate-700">{def.inputLabel}</p>
        <dl className="mt-4 space-y-2.5 text-sm">
          <div className="flex justify-between gap-4 border-b border-slate-200 pb-2">
            <dt className="font-medium text-slate-700">Source</dt>
            <dd className="font-semibold text-slate-950">{sourceText}</dd>
          </div>
          <div className="flex justify-between gap-4 border-b border-slate-200 pb-2">
            <dt className="font-medium text-slate-700">Approved input</dt>
            <dd className="font-mono text-[13px] font-medium text-slate-950">
              {state.workbook.approvedInputVersion}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="font-medium text-slate-700">Chamber target</dt>
            <dd className="text-right text-slate-950">
              {def.id} {def.name}
            </dd>
          </div>
        </dl>
      </div>
    );
  }

  if (tab === 'processing') {
    return (
      <div className="rounded-lg border border-slate-300 bg-white p-5 shadow-xs">
        <h3 className="text-[15px] font-semibold text-slate-950">Processing</h3>
        <div className="mt-2 text-[13px] text-slate-700">
          Runner:{' '}
          <span className="font-mono font-semibold text-slate-950">
            mara-runner-{def.flow.toLowerCase()}-{def.id.toLowerCase()}
          </span>
        </div>
        <p className="mt-3 text-[13px] text-slate-700">
          {runtime.runCount === 0
            ? 'No run steps recorded in this session.'
            : `${runtime.runCount} run(s) recorded locally.`}
        </p>
      </div>
    );
  }

  if (tab === 'egress') {
    return (
      <div className="rounded-lg border border-slate-300 bg-white p-5 shadow-xs">
        <h3 className="text-[15px] font-semibold text-slate-950">Egress</h3>
        <dl className="mt-3 space-y-2.5 text-sm">
          <div className="flex justify-between gap-4 border-b border-slate-200 pb-2">
            <dt className="font-medium text-slate-700">Target artifact</dt>
            <dd className="font-semibold text-slate-950">{def.outputLabel}</dd>
          </div>
          <div className="flex justify-between gap-4 border-b border-slate-200 pb-2">
            <dt className="font-medium text-slate-700">Contract schema</dt>
            <dd className="font-mono text-[13px] font-medium text-slate-950">
              mara.chamber.{def.id.toLowerCase()}.v1
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="font-medium text-slate-700">Staging status</dt>
            <dd className="text-right text-slate-900">
              {runtime.hasLocalPayload ? 'Staged downstairs in local workspace' : 'None'}
            </dd>
          </div>
        </dl>
      </div>
    );
  }

  if (tab === 'verification') {
    return (
      <div className="rounded-lg border border-slate-300 bg-white p-5 shadow-xs">
        <h3 className="text-[15px] font-semibold text-slate-950">Verification</h3>
        <p className="mt-1 text-[13px] text-slate-700">
          Operator explicit Approve required before shared library check-in and gate advance.
        </p>
        <p className="mt-3 text-[13px] text-slate-700">
          {runtime.runCount === 0
            ? 'No verification checks have run yet.'
            : 'No verification results returned from a connected verifier.'}
        </p>
      </div>
    );
  }

  if (tab === 'dependencies') {
    return (
      <div className="rounded-lg border border-slate-300 bg-white p-5 shadow-xs">
        <h3 className="text-[15px] font-semibold text-slate-950">Dependencies</h3>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <div className="text-[13px] font-semibold text-slate-700">Upstream gates</div>
            <ul className="mt-2 space-y-1.5 text-[15px] text-slate-900">
              <li>
                {chamberId === 'A1'
                  ? 'None (entry chamber)'
                  : chamberId === 'B1'
                  ? 'A5 Disposition or admitted supplied posting'
                  : `Prior gate in Flow ${def.flow}`}
              </li>
            </ul>
          </div>
          <div>
            <div className="text-[13px] font-semibold text-slate-700">External services</div>
            <ul className="mt-2 space-y-1.5 text-[15px] text-slate-900">
              <li>
                Workbook: {isWorkbookConnected ? 'Connected' : 'Not connected'}
              </li>
              {chamberId === 'B1' && (
                <li>
                  Voyant corpus:{' '}
                  {state.voyant.status === 'reachable'
                    ? 'Reachable'
                    : state.voyant.status === 'unreachable'
                    ? 'Unreachable'
                    : 'Not checked yet'}
                </li>
              )}
            </ul>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-slate-300 bg-white p-5 shadow-xs">
      <h3 className="text-[15px] font-semibold text-slate-950">Operational State</h3>
      <dl className="mt-3 space-y-2.5 text-sm">
        <div className="flex justify-between gap-4 border-b border-slate-200 pb-2">
          <dt className="font-medium text-slate-700">Chamber status</dt>
          <dd className="font-semibold text-slate-950">{statusText}</dd>
        </div>
        <div className="flex justify-between gap-4 border-b border-slate-200 pb-2">
          <dt className="font-medium text-slate-700">Run count</dt>
          <dd className="font-mono text-[13px] font-medium text-slate-950 tabular-nums">
            {runtime.runCount}
          </dd>
        </div>
        <div className="flex justify-between gap-4 border-b border-slate-200 pb-2">
          <dt className="font-medium text-slate-700">Local payload staged</dt>
          <dd className="font-mono text-[13px] font-medium text-slate-950">
            {runtime.hasLocalPayload ? 'Yes (downstairs)' : 'No'}
          </dd>
        </div>
        <div className="flex justify-between gap-4 border-b border-slate-200 pb-2">
          <dt className="font-medium text-slate-700">Workbook connection</dt>
          <dd className="text-right font-medium text-slate-950">
            {isWorkbookConnected ? 'Connected' : 'Not connected'}
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="font-medium text-slate-700">Cloud lock rule</dt>
          <dd className="text-right text-slate-900">
            Shared library commits occur strictly on Approve.
          </dd>
        </div>
      </dl>
    </div>
  );
}
