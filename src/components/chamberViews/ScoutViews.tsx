import {
  AdmittedPosting,
  ChamberId,
  ChamberRuntime,
  ScoutSearchCriteria,
} from '../../types/mara';

interface ScoutViewsProps {
  chamberId: ChamberId;
  runtime: ChamberRuntime;
  isBypassed: boolean;
  admittedPosting: AdmittedPosting | null;
  scoutCriteria: ScoutSearchCriteria;
  onUpdateScoutCriteria: (patch: Partial<ScoutSearchCriteria>) => void;
}

export function ScoutViews({
  chamberId,
  runtime,
  isBypassed,
  admittedPosting,
  scoutCriteria,
  onUpdateScoutCriteria,
}: ScoutViewsProps) {
  if (isBypassed) {
    return (
      <div className="rounded-lg border border-slate-300 bg-white p-6 text-[15px] text-slate-800 shadow-xs">
        <p className="font-semibold text-slate-950">Bypassed — operator supplied job</p>
        <p className="mt-1.5 leading-relaxed">
          {admittedPosting ? (
            <>
              Posting <span className="font-mono font-semibold text-slate-950">{admittedPosting.jobId}</span>{' '}
              ({admittedPosting.title} at {admittedPosting.organization}) was admitted to MARA B1.
            </>
          ) : (
            'An operator-supplied posting was admitted directly to MARA B1.'
          )}{' '}
          Switch to &ldquo;Start with Scout&rdquo; in the top bar to open a blank Scout session.
        </p>
      </div>
    );
  }

  if (chamberId === 'A1') {
    const isEditable = runtime.status === 'ready' || runtime.status === 'waiting';

    if (isEditable) {
      return (
        <div className="rounded-lg border border-slate-300 bg-white p-5 shadow-xs">
          <div className="border-b border-slate-200 pb-3">
            <h3 className="text-base font-semibold text-slate-950">Scout search criteria</h3>
            <p className="mt-0.5 text-[13px] text-slate-700">
              Enter search criteria to enable Start for A1.
            </p>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="scout-target-titles"
                className="block text-[13px] font-semibold text-slate-800"
              >
                Target titles
              </label>
              <textarea
                id="scout-target-titles"
                rows={3}
                value={scoutCriteria.targetTitles}
                onChange={(e) => onUpdateScoutCriteria({ targetTitles: e.target.value })}
                placeholder="Enter target job titles"
                className="mt-1.5 w-full rounded-md border border-slate-400 bg-white px-3 py-2 text-[13px] text-slate-950 placeholder:text-slate-500 focus:border-blue-900 focus:outline-none focus:ring-1 focus:ring-blue-900"
              />
            </div>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="scout-locations"
                  className="block text-[13px] font-semibold text-slate-800"
                >
                  Locations
                </label>
                <input
                  id="scout-locations"
                  type="text"
                  value={scoutCriteria.locations}
                  onChange={(e) => onUpdateScoutCriteria({ locations: e.target.value })}
                  placeholder="Enter locations or remote bounds"
                  className="mt-1.5 w-full rounded-md border border-slate-400 bg-white px-3 py-2 text-[13px] text-slate-950 placeholder:text-slate-500 focus:border-blue-900 focus:outline-none focus:ring-1 focus:ring-blue-900"
                />
              </div>

              <div>
                <label
                  htmlFor="scout-source-boards"
                  className="block text-[13px] font-semibold text-slate-800"
                >
                  Source boards
                </label>
                <input
                  id="scout-source-boards"
                  type="text"
                  value={scoutCriteria.sourceBoards}
                  onChange={(e) => onUpdateScoutCriteria({ sourceBoards: e.target.value })}
                  placeholder="Enter job boards or career portals"
                  className="mt-1.5 w-full rounded-md border border-slate-400 bg-white px-3 py-2 text-[13px] text-slate-950 placeholder:text-slate-500 focus:border-blue-900 focus:outline-none focus:ring-1 focus:ring-blue-900"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="scout-exclusions"
                className="block text-[13px] font-semibold text-slate-800"
              >
                Exclusions
              </label>
              <input
                id="scout-exclusions"
                type="text"
                value={scoutCriteria.exclusions}
                onChange={(e) => onUpdateScoutCriteria({ exclusions: e.target.value })}
                placeholder="Enter exclusion filters"
                className="mt-1.5 w-full rounded-md border border-slate-400 bg-white px-3 py-2 text-[13px] text-slate-950 placeholder:text-slate-500 focus:border-blue-900 focus:outline-none focus:ring-1 focus:ring-blue-900"
              />
            </div>

            <div>
              <label
                htmlFor="scout-max-age"
                className="block text-[13px] font-semibold text-slate-800"
              >
                Max posting age (days)
              </label>
              <input
                id="scout-max-age"
                type="text"
                inputMode="numeric"
                value={scoutCriteria.maxAgeDays}
                onChange={(e) => onUpdateScoutCriteria({ maxAgeDays: e.target.value })}
                placeholder="Enter maximum posting age"
                className="mt-1.5 w-full rounded-md border border-slate-400 bg-white px-3 py-2 text-[13px] text-slate-950 placeholder:text-slate-500 focus:border-blue-900 focus:outline-none focus:ring-1 focus:ring-blue-900"
              />
            </div>
          </div>
        </div>
      );
    }

    if (runtime.status === 'running' || runtime.status === 'hung') {
      return (
        <div className="rounded-lg border border-slate-300 bg-white p-6 shadow-xs">
          <p className="text-[15px] font-semibold text-slate-950">
            {runtime.status === 'running' ? 'Executing A1...' : 'A1 runner stalled — awaiting Retry'}
          </p>
        </div>
      );
    }

    return (
      <div className="rounded-lg border border-slate-300 bg-white p-5 shadow-xs">
        <h3 className="text-[15px] font-semibold text-slate-950">Staged search criteria</h3>
        <dl className="mt-3 space-y-2.5 text-sm">
          <div className="flex justify-between gap-4 border-b border-slate-200 pb-2">
            <dt className="font-medium text-slate-700">Target titles</dt>
            <dd className="text-right font-semibold text-slate-950">
              {scoutCriteria.targetTitles.trim() || '—'}
            </dd>
          </div>
          <div className="flex justify-between gap-4 border-b border-slate-200 pb-2">
            <dt className="font-medium text-slate-700">Locations</dt>
            <dd className="text-right font-semibold text-slate-950">
              {scoutCriteria.locations.trim() || '—'}
            </dd>
          </div>
          <div className="flex justify-between gap-4 border-b border-slate-200 pb-2">
            <dt className="font-medium text-slate-700">Source boards</dt>
            <dd className="text-right font-semibold text-slate-950">
              {scoutCriteria.sourceBoards.trim() || '—'}
            </dd>
          </div>
          <div className="flex justify-between gap-4 border-b border-slate-200 pb-2">
            <dt className="font-medium text-slate-700">Exclusions</dt>
            <dd className="text-right text-slate-900">
              {scoutCriteria.exclusions.trim() || '—'}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="font-medium text-slate-700">Max posting age</dt>
            <dd className="font-mono font-semibold text-slate-950 tabular-nums">
              {scoutCriteria.maxAgeDays.trim() || '—'}
            </dd>
          </div>
        </dl>
      </div>
    );
  }

  if (
    runtime.status === 'waiting' ||
    runtime.status === 'ready' ||
    runtime.status === 'running' ||
    runtime.status === 'hung'
  ) {
    return (
      <div className="rounded-lg border border-slate-300 bg-white p-6 shadow-xs">
        <p className="text-[15px] font-semibold text-slate-950">
          {runtime.status === 'running'
            ? `Executing ${chamberId}...`
            : runtime.status === 'hung'
            ? `${chamberId} runner stalled — awaiting Retry`
            : `${chamberId} has not run yet`}
        </p>
        <p className="mt-1.5 text-sm text-slate-700">
          {chamberId === 'A2' && 'Click Start to dispatch the Scout runner against approved A1 search bounds.'}
          {chamberId === 'A3' && 'Click Start to normalize returned captures and build the candidate shortlist.'}
          {chamberId === 'A4' && 'Click Start to hash-lock and verify provenance on the selected posting snapshot.'}
          {chamberId === 'A5' && 'Click Start to prepare the disposition handoff package for MARA B1.'}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-slate-300 bg-white p-6 shadow-xs">
      <p className="text-[15px] font-semibold text-slate-950">No {chamberId} output returned</p>
      <p className="mt-1.5 text-sm text-slate-700">
        No Scout runner service is connected. Fields remain empty until a connected runner returns data.
      </p>
    </div>
  );
}
