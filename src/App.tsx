import { useEffect, useRef, useState } from 'react';
import { FlowAccordion } from './components/FlowAccordion';
import { TopBar } from './components/TopBar';
import { WorkbookStrip } from './components/WorkbookStrip';
import {
  admitSuppliedPosting,
  applyVoyantProbeResult,
  approveChamber,
  beginChamberRun,
  beginVoyantPing,
  completeChamberRun,
  createInitialState,
  getActiveChamberId,
  isValidVoyantUrl,
  openDisapproveBox,
  restartLeg,
  retryChamberWithReason,
  selectChamber,
  selectFlow,
  setInspectionTab,
  setVoyantUrl,
  submitDisapproveReason,
  updateDisapproveDraft,
  updatePostingDraft,
  updateScoutCriteria,
} from './engine/workflowEngine';
import {
  ChamberId,
  EntryMode,
  FlowId,
  InspectionTab,
  PostingIntakeDraft,
  ScoutSearchCriteria,
  WorkflowState,
} from './types/mara';

export default function App() {
  const [state, setState] = useState<WorkflowState>(() => createInitialState('supplied_job'));
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const scheduleCompletion = (chamberId: ChamberId) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setState((prev) => completeChamberRun(prev, chamberId));
      timerRef.current = null;
    }, 240);
  };

  const handleSelectEntryMode = (mode: EntryMode) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setState(createInitialState(mode));
  };

  const handleStart = (chamberId: ChamberId) => {
    setState((prev) => {
      const next = beginChamberRun(prev, chamberId, { isRetry: false });
      if (next.chambers[chamberId].status === 'running') {
        scheduleCompletion(chamberId);
      }
      return next;
    });
  };

  const handleRetry = (chamberId: ChamberId) => {
    setState((prev) => {
      const next = retryChamberWithReason(prev, chamberId);
      if (next.chambers[chamberId].status === 'running') {
        scheduleCompletion(chamberId);
      }
      return next;
    });
  };

  const handleOpenDisapprove = (chamberId: ChamberId) => {
    setState((prev) => openDisapproveBox(prev, chamberId));
  };

  const handleUpdateDisapproveDraft = (text: string) => {
    setState((prev) => updateDisapproveDraft(prev, text));
  };

  const handleConfirmDisapprove = (chamberId: ChamberId) => {
    setState((prev) => submitDisapproveReason(prev, chamberId));
  };

  const handleRestartLeg = (flowId: FlowId) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setState((prev) => restartLeg(prev, flowId));
  };

  const handleApprove = (chamberId: ChamberId) => {
    setState((prev) => approveChamber(prev, chamberId));
  };

  const handleSelectFlow = (flowId: FlowId) => {
    setState((prev) => selectFlow(prev, flowId));
  };

  const handleSelectChamber = (chamberId: ChamberId) => {
    setState((prev) => selectChamber(prev, chamberId));
  };

  const handleSelectTab = (tab: InspectionTab) => {
    setState((prev) => setInspectionTab(prev, tab));
  };

  const handleChangeVoyantUrl = (url: string) => {
    setState((prev) => setVoyantUrl(prev, url));
  };

  const handlePingVoyant = async () => {
    const targetUrl = state.voyant.url.trim();
    if (!isValidVoyantUrl(targetUrl)) {
      setState((prev) =>
        applyVoyantProbeResult(prev, {
          reachable: false,
          corpusLabel: null,
          documentCount: null,
        })
      );
      return;
    }

    setState((prev) => beginVoyantPing(prev));

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch(targetUrl, { method: 'GET', signal: controller.signal });
      if (!res.ok) {
        setState((prev) =>
          applyVoyantProbeResult(prev, {
            reachable: false,
            corpusLabel: null,
            documentCount: null,
          })
        );
        return;
      }

      const text = await res.text();
      if (!text.trim()) {
        setState((prev) =>
          applyVoyantProbeResult(prev, {
            reachable: true,
            corpusLabel: null,
            documentCount: null,
          })
        );
        return;
      }

      let corpusLabel: string | null = null;
      let documentCount: number | null = null;
      try {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        if (typeof parsed.corpusLabel === 'string' && parsed.corpusLabel.trim()) {
          corpusLabel = parsed.corpusLabel.trim();
        }
        if (typeof parsed.documentCount === 'number' && Number.isFinite(parsed.documentCount)) {
          documentCount = parsed.documentCount;
        }
      } catch {
        // Non-JSON response leaves metadata fields empty
      }

      setState((prev) =>
        applyVoyantProbeResult(prev, {
          reachable: true,
          corpusLabel,
          documentCount,
        })
      );
    } catch {
      setState((prev) =>
        applyVoyantProbeResult(prev, {
          reachable: false,
          corpusLabel: null,
          documentCount: null,
        })
      );
    } finally {
      window.clearTimeout(timeoutId);
    }
  };

  const handleUpdatePostingDraft = (patch: Partial<PostingIntakeDraft>) => {
    setState((prev) => updatePostingDraft(prev, patch));
  };

  const handleAdmitPosting = () => {
    setState((prev) => admitSuppliedPosting(prev));
  };

  const handleUpdateScoutCriteria = (patch: Partial<ScoutSearchCriteria>) => {
    setState((prev) => updateScoutCriteria(prev, patch));
  };

  const activeChamberId = getActiveChamberId(state);
  const activeRuntime = state.chambers[activeChamberId];
  const hasLocalUnapprovedWork =
    activeRuntime.hasLocalPayload && activeRuntime.status !== 'approved';

  return (
    <div className="min-h-screen bg-slate-200 text-slate-950">
      <TopBar
        entryMode={state.entryMode}
        onSelectEntryMode={handleSelectEntryMode}
      />

      <WorkbookStrip
        workbook={state.workbook}
        hasLocalUnapprovedWork={hasLocalUnapprovedWork}
        activeChamberId={activeChamberId}
      />

      <main className="mx-auto max-w-[1400px] px-6 py-6">
        <FlowAccordion
          state={state}
          onSelectFlow={handleSelectFlow}
          onSelectChamber={handleSelectChamber}
          onStart={handleStart}
          onRetry={handleRetry}
          onOpenDisapprove={handleOpenDisapprove}
          onUpdateDisapproveDraft={handleUpdateDisapproveDraft}
          onConfirmDisapprove={handleConfirmDisapprove}
          onRestartLeg={handleRestartLeg}
          onApprove={handleApprove}
          onSelectTab={handleSelectTab}
          onChangeVoyantUrl={handleChangeVoyantUrl}
          onPingVoyant={handlePingVoyant}
          onUpdatePostingDraft={handleUpdatePostingDraft}
          onAdmitPosting={handleAdmitPosting}
          onUpdateScoutCriteria={handleUpdateScoutCriteria}
        />
      </main>
    </div>
  );
}
