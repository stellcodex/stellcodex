import { Button } from "@/components/primitives/Button";
import { Card } from "@/components/primitives/Card";
import type { DecisionRecord, DfmRecord, RequiredInputRecord } from "@/lib/contracts/ui";

import { ActivityEvidencePanel } from "../intelligence/ActivityEvidencePanel";
import { ApprovalPanel } from "../intelligence/ApprovalPanel";
import { DecisionPanel } from "../intelligence/DecisionPanel";
import { DfmReportPanel } from "../intelligence/DfmReportPanel";
import { RequiredInputsPanel } from "../intelligence/RequiredInputsPanel";
import { RisksPanel } from "../intelligence/RisksPanel";
import { StatePanel } from "../intelligence/StatePanel";

export interface ViewerIntelligencePanelProps {
  decision: DecisionRecord | null;
  decisionError: string | null;
  decisionLoading: boolean;
  inputsLoading: boolean;
  dfm: DfmRecord | null;
  dfmError: string | null;
  fields: RequiredInputRecord[];
  fileCreatedAt: string;
  fileStateMessage: string;
  fileStatus: string;
  inputsError: string | null;
  onRetryDecision: () => void;
  onApprove: (reason?: string) => Promise<void>;
  onChange: (key: string, value: string) => void;
  onReject: (reason?: string) => Promise<void>;
  onSubmit: () => Promise<boolean>;
  rerunSupported: boolean;
  shareCount: number;
  values: Record<string, string>;
}

export function ViewerIntelligencePanel({
  decision,
  decisionError,
  decisionLoading,
  inputsLoading,
  dfm,
  dfmError,
  fields,
  fileCreatedAt,
  fileStateMessage,
  fileStatus,
  inputsError,
  onRetryDecision,
  onApprove,
  onChange,
  onReject,
  onSubmit,
  rerunSupported,
  shareCount,
  values,
}: ViewerIntelligencePanelProps) {
  const currentDecision = decisionError || decisionLoading ? null : decision;
  const hasStatus = Boolean(fileStateMessage || decisionError || decisionLoading || dfmError);

  return (
    <div className="space-y-4">
      {hasStatus ? (
        <Card title="Status">
          <div className="space-y-2 text-sm text-[var(--foreground-muted)]">
            {fileStateMessage ? <div>{fileStateMessage}</div> : null}
            {decisionLoading ? <div role="status">Checking the current decision…</div> : null}
            {decisionError ? (
              <div className="space-y-2">
                <div role="status">{decisionError}</div>
                <Button onClick={onRetryDecision} size="sm">Retry decision</Button>
              </div>
            ) : null}
            {dfmError ? <div>{dfmError}</div> : null}
          </div>
        </Card>
      ) : null}
      <StatePanel decision={currentDecision} />
      <RequiredInputsPanel error={inputsError} fields={fields} onChange={onChange} onSubmit={onSubmit} unavailable={!currentDecision || inputsLoading} values={values} />
      <DecisionPanel decision={currentDecision} />
      <RisksPanel decision={currentDecision} dfm={dfm} />
      <DfmReportPanel report={dfm} rerunSupported={rerunSupported} />
      <ActivityEvidencePanel createdAt={fileCreatedAt} shareCount={shareCount} status={fileStatus} />
      <ApprovalPanel decision={currentDecision} onApprove={onApprove} onReject={onReject} />
    </div>
  );
}
