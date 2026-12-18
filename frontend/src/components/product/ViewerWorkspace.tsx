"use client";

import * as React from "react";

import { approveSession, rejectSession } from "@/lib/api/orchestrator";
import { Card } from "@/components/primitives/Card";
import { ShareDialog } from "@/components/shares/ShareDialog";
import { RouteErrorState } from "@/components/states/RouteErrorState";
import { RouteLoadingState } from "@/components/states/RouteLoadingState";
import type { ViewerNodeRecord } from "@/lib/contracts/ui";
import { useDecision } from "@/lib/hooks/useDecision";
import { useDfmReport } from "@/lib/hooks/useDfmReport";
import { usePolling } from "@/lib/hooks/usePolling";
import { useRequiredInputs } from "@/lib/hooks/useRequiredInputs";
import { useShares } from "@/lib/hooks/useShares";
import { useViewerData } from "@/lib/hooks/useViewerData";
import { cn } from "@/lib/utils";
import { useViewerStore } from "@/lib/stores/viewerStore";

import { AssemblyTree } from "../viewer/AssemblyTree";
import { SelectionInfo } from "../viewer/SelectionInfo";
import { TreeSearch } from "../viewer/TreeSearch";
import { ViewerCanvas } from "../viewer/ViewerCanvas";
import { ViewerToolbar } from "../viewer/ViewerToolbar";
import { ViewerIntelligencePanel } from "./ViewerIntelligencePanel";

export interface ViewerWorkspaceProps {
  fileId: string;
  returnProjectId?: string;
}

function filterNodes(query: string, nodes: ViewerNodeRecord[]) {
  if (!query.trim()) return nodes;
  const token = query.trim().toLowerCase();
  return nodes
    .map((node) => {
      const children = filterNodes(token, node.children);
      const matches = node.label.toLowerCase().includes(token) || node.occurrenceId.toLowerCase().includes(token);
      if (matches || children.length > 0) return { ...node, children };
      return null;
    })
    .filter((node): node is NonNullable<typeof node> => Boolean(node));
}

export function ViewerWorkspace({ fileId, returnProjectId }: ViewerWorkspaceProps) {
  const { viewer, loading, error, refresh } = useViewerData(fileId);
  const { decision, error: decisionError, loading: decisionLoading, refresh: refreshDecision } = useDecision({ fileId });
  const { report, error: dfmError, refresh: refreshDfm, rerunSupported } = useDfmReport(fileId);
  const { fields, values, error: inputsError, loading: inputsLoading, available: inputsAvailable, setValue, submit } = useRequiredInputs(decision?.sessionId ?? null);
  const { create, shares } = useShares(fileId);
  const {
    hiddenNodeIds,
    isolatedNodeId,
    resetVisibility,
    searchQuery,
    selectedNodeIds,
    setIsolatedNodeId,
    setSearchQuery,
    setSelectedNodeIds,
    toggleHiddenNode,
  } = useViewerStore();
  const [shareDialogOpen, setShareDialogOpen] = React.useState(false);
  const [inspector, setInspector] = React.useState<"assembly" | "analysis" | null>(null);
  const [fitSequence, setFitSequence] = React.useState(0);
  const [fitMode, setFitMode] = React.useState<"model" | "selection" | "reset" | null>(null);
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    setInspector(null);
    setSelectedNodeIds([]);
    setIsolatedNodeId(null);
    setSearchQuery("");
    resetVisibility();
  }, [fileId, resetVisibility, setIsolatedNodeId, setSearchQuery, setSelectedNodeIds]);

  usePolling({
    enabled: Boolean(viewer && viewer.state === "processing"),
    intervalMs: 5000,
    callback: async () => {
      await Promise.all([refresh(), refreshDecision(), refreshDfm()]);
    },
  });

  if (loading) return <RouteLoadingState title="Loading viewer workspace" />;
  if (error || !viewer) return <RouteErrorState actionLabel="Retry" description={error || "Viewer data unavailable."} onAction={() => void refresh()} title="Viewer unavailable" />;

  const filteredNodes = filterNodes(searchQuery, viewer.nodes);
  const activeShareCount = shares.filter((share) => share.status === "active").length;

  async function handleApproval(action: "approve" | "reject", reason?: string) {
    if (!decision?.sessionId || decision.approvalRequired !== true) return;
    if (action === "approve") {
      await approveSession(decision.sessionId, reason);
    } else {
      await rejectSession(decision.sessionId, reason);
    }
    await refreshDecision();
  }

  async function handleSubmitInputs() {
    if (!decision?.sessionId || inputsLoading || !inputsAvailable) return false;
    const accepted = await submit();
    if (accepted) {
      await Promise.all([refresh(), refreshDecision(), refreshDfm()]);
    }
    return accepted;
  }

  return (
    <div className="flex h-full min-h-0 flex-col rounded-xl border border-slate-200 bg-white" ref={containerRef} translate="no">
      <ViewerToolbar
        file={viewer.file}
        returnProjectId={returnProjectId}
        onOpenShare={() => setShareDialogOpen(true)}
        onToggleFullscreen={() => {
          if (!containerRef.current || !document.fullscreenEnabled) return;
          if (document.fullscreenElement) {
            void document.exitFullscreen().catch(() => {});
          } else {
            void containerRef.current.requestFullscreen().catch(() => {});
          }
        }}
      />

      <div className="min-h-0 flex-1 md:overflow-auto xl:overflow-hidden">
        <div className="viewer-grid grid min-h-full min-w-0 grid-cols-1 xl:h-full xl:min-h-0 xl:grid-cols-[240px_minmax(0,1fr)_300px] xl:grid-rows-[minmax(0,1fr)]">
          <aside id="viewer-assembly" className={cn("viewer-inspector-pane order-3 min-h-0 min-w-0 border-t border-slate-200 bg-white xl:order-none xl:block xl:overflow-y-auto xl:border-r xl:border-t-0", inspector !== "assembly" && "hidden")}>
            <div className="flex h-full min-h-0 flex-col gap-4 px-4 py-4">
              <Card title="Assembly">
                <div className="space-y-3 text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="text-[var(--foreground-soft)]">Occurrences</span>
                    <span className="font-medium text-[var(--foreground-strong)]">{viewer.occurrenceCount}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[var(--foreground-soft)]">Model state</span>
                    <span className="font-medium text-[var(--foreground-strong)]">{viewer.state}</span>
                  </div>
                </div>
              </Card>
              <TreeSearch onChange={setSearchQuery} value={searchQuery} />
              <SelectionInfo hiddenCount={hiddenNodeIds.length} isolatedNodeId={isolatedNodeId} selectedCount={selectedNodeIds.length} />
              <div className="min-h-0 flex-1">
                <AssemblyTree
                  hiddenIds={hiddenNodeIds}
                  isolatedNodeId={isolatedNodeId}
                  nodes={filteredNodes}
                  onHide={toggleHiddenNode}
                  onIsolate={(nodeId) => setIsolatedNodeId(isolatedNodeId === nodeId ? null : nodeId)}
                  onReset={resetVisibility}
                  onSelect={(nodeId) => setSelectedNodeIds([nodeId])}
                  selectedIds={selectedNodeIds}
                />
              </div>
            </div>
          </aside>

          <section className="viewer-stage order-1 min-h-[360px] min-w-0 bg-white p-2 sm:p-3 xl:order-none xl:min-h-0">
            <ViewerCanvas
              fitMode={fitMode}
              fitSequence={fitSequence}
              onFitModel={() => { setFitMode("model"); setFitSequence((n) => n + 1); }}
              onFitSelection={selectedNodeIds.length ? () => { setFitMode("selection"); setFitSequence((n) => n + 1); } : undefined}
              onResetView={() => {
                resetVisibility();
                setSelectedNodeIds([]);
                setFitMode("reset");
                setFitSequence((n) => n + 1);
              }}
              hiddenOccurrenceIds={hiddenNodeIds}
              isolatedOccurrenceId={isolatedNodeId}
              onSelectOccurrence={(occurrenceId) => setSelectedNodeIds([occurrenceId])}
              selectedOccurrenceIds={selectedNodeIds}
              viewer={viewer}
            />
          </section>

          <div className="viewer-inspector-switch order-2 grid grid-cols-2 gap-2 px-2 pb-2 sm:px-3 xl:hidden" aria-label="Viewer side panels" role="group">
            {(["assembly", "analysis"] as const).map((panel) => (
              <button key={panel} type="button" aria-expanded={inspector === panel} aria-controls={`viewer-${panel}`}
                className={cn("min-h-11 rounded-xl border px-3 text-sm font-medium", inspector === panel ? "border-sky-200 bg-sky-50 text-sky-900" : "border-slate-200 text-slate-700")}
                onClick={() => setInspector(inspector === panel ? null : panel)}>
                {panel === "assembly" ? "Assembly" : "Analysis"}
              </button>
            ))}
          </div>
          <aside id="viewer-analysis" className={cn("viewer-inspector-pane order-4 min-h-0 min-w-0 overflow-y-auto border-t border-slate-200 bg-white p-4 xl:order-none xl:block xl:border-l xl:border-t-0", inspector !== "analysis" && "hidden")}>
            <ViewerIntelligencePanel
              decision={decision}
              decisionError={decisionError}
              decisionLoading={decisionLoading}
              dfm={report}
              dfmError={dfmError}
              fields={fields}
              fileCreatedAt={viewer.file.createdAt}
              fileStateMessage={viewer.stateMessage}
              fileStatus={viewer.file.status}
              inputsError={inputsError}
              inputsLoading={inputsLoading || !inputsAvailable}
              onRetryDecision={() => void refreshDecision()}
              onApprove={(reason) => handleApproval("approve", reason)}
              onChange={setValue}
              onReject={(reason) => handleApproval("reject", reason)}
              onSubmit={handleSubmitInputs}
              rerunSupported={rerunSupported}
              shareCount={activeShareCount}
              values={values}
            />
          </aside>
        </div>
      </div>

      <ShareDialog
        onClose={() => setShareDialogOpen(false)}
        onCreate={async (permission, expiresInSeconds) => {
          await create(viewer.file.fileId, permission, expiresInSeconds);
        }}
        open={shareDialogOpen}
      />
    </div>
  );
}
