import { ChamberId, ChamberRuntime } from '../../types/mara';

interface FactoryViewsProps {
  chamberId: ChamberId;
  runtime: ChamberRuntime;
}

export function FactoryViews({ chamberId, runtime }: FactoryViewsProps) {
  const hasCompleted =
    runtime.status === 'awaiting_approval' ||
    runtime.status === 'approved' ||
    runtime.status === 'rejected' ||
    runtime.status === 'checkin_failed';

  if (!hasCompleted) {
    return (
      <div className="rounded-lg border border-slate-300 bg-white p-6 text-sm text-slate-800 shadow-xs">
        <p className="text-[15px] font-semibold text-slate-950">
          {runtime.status === 'hung'
            ? `${chamberId} runner hung — use Retry above`
            : `${chamberId} awaiting execution`}
        </p>
        <p className="mt-1 text-slate-700">
          {chamberId === 'C1' && 'Click Start to resolve entities, employment spans, and checked-zero exclusions from B5 PRISM.'}
          {chamberId === 'C2' && 'Click Start to express resolved claims into tailored résumé bullet statements.'}
          {chamberId === 'C3' && 'Click Start to construct and mint the structured résumé artifact with full citation lineage.'}
          {chamberId === 'C4' && 'Click Start to validate ATS structure, chronology, and zero-unsupported-claim rules.'}
          {chamberId === 'C5' && 'Click Start to stage the final formatted résumé preview for release sign-off.'}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-slate-300 bg-white p-6 shadow-xs">
      <p className="text-[15px] font-semibold text-slate-950">No {chamberId} output returned</p>
      <p className="mt-1.5 text-sm text-slate-700">
        No Résumé Factory service is connected. Fields remain empty until a connected runner returns data.
      </p>
    </div>
  );
}
