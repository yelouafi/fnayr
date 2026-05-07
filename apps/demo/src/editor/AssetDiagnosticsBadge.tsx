import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import type {
  AssetDiagnostic,
  AssetDiagnosticStatus,
} from "./AssetDiagnosticsStore";

export const assetDiagnosticStatusOrder: Record<AssetDiagnosticStatus, number> =
  {
    error: 0,
    loading: 1,
    ready: 2,
  };

export function assetDiagnosticStatusLabel(
  status: AssetDiagnosticStatus
): string {
  switch (status) {
    case "error":
      return "Error";
    case "loading":
      return "Loading";
    case "ready":
      return "Ready";
  }
}

export function assetDiagnosticStatusClass(
  status: AssetDiagnosticStatus
): string {
  switch (status) {
    case "error":
      return "text-danger bg-danger-dim border-danger/30";
    case "loading":
      return "text-accent bg-accent-dim border-accent/30";
    case "ready":
      return "text-success bg-success-dim border-success/30";
  }
}

export function getWorstDiagnosticStatus(
  diagnostics: readonly AssetDiagnostic[]
): AssetDiagnosticStatus | null {
  if (diagnostics.length === 0) {
    return null;
  }
  return diagnostics
    .map((diagnostic) => diagnostic.status)
    .sort(
      (left, right) =>
        assetDiagnosticStatusOrder[left] - assetDiagnosticStatusOrder[right]
    )[0];
}

export function AssetDiagnosticIcon({
  status,
  size = 11,
}: {
  status: AssetDiagnosticStatus;
  size?: number;
}) {
  if (status === "error") {
    return <AlertTriangle size={size} strokeWidth={2} />;
  }
  if (status === "ready") {
    return <CheckCircle2 size={size} strokeWidth={2} />;
  }
  return <Loader2 size={size} strokeWidth={2} />;
}

export function AssetStatusBadge({
  status,
  label = assetDiagnosticStatusLabel(status),
  testId,
  title,
  className = "",
}: {
  status: AssetDiagnosticStatus;
  label?: string;
  testId?: string;
  title?: string;
  className?: string;
}) {
  return (
    <span
      data-testid={testId}
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none normal-case tracking-normal ${assetDiagnosticStatusClass(
        status
      )} ${className}`}
      title={title}
    >
      <AssetDiagnosticIcon status={status} />
      {label}
    </span>
  );
}
