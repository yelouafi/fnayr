import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import type {
  AssetDiagnostic,
  AssetDiagnosticStatus,
  AssetManifestStore,
} from "@fnayr/editor-assets";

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

export function getAssetReferenceUris(
  assetManifestStore: AssetManifestStore,
  uri: string
): string[] {
  if (!uri) {
    return [];
  }

  const resolvedUri = assetManifestStore.resolveCatalogUri(uri);
  const catalogEntry = uri.startsWith("asset:")
    ? assetManifestStore.getEntry(uri.slice("asset:".length))
    : assetManifestStore.getEntryByUri(resolvedUri) ??
      assetManifestStore.getEntryByUri(uri);
  const stableUri = catalogEntry
    ? assetManifestStore.stableUriForEntry(catalogEntry)
    : "";

  return Array.from(new Set([uri, resolvedUri, stableUri].filter(Boolean)));
}

export function canInspectAssetPath(path: string): boolean {
  return (
    path.length > 0 &&
    !path.startsWith("asset:") &&
    !path.startsWith("http://") &&
    !path.startsWith("https://")
  );
}

export function getDiagnosticsForAssetUris(
  diagnostics: readonly AssetDiagnostic[],
  uris: readonly string[],
  sub?: string
): AssetDiagnostic[] {
  const candidates = new Set(uris.filter(Boolean));
  if (candidates.size === 0) {
    return [];
  }

  return diagnostics.filter((diagnostic) => {
    if (
      !candidates.has(diagnostic.uri) &&
      !candidates.has(diagnostic.resolvedUri)
    ) {
      return false;
    }

    return sub === undefined || (diagnostic.sub ?? "") === sub;
  });
}

export function getDiagnosticsForAssetReference(
  diagnostics: readonly AssetDiagnostic[],
  assetManifestStore: AssetManifestStore,
  uri: string,
  sub?: string
): AssetDiagnostic[] {
  return getDiagnosticsForAssetUris(
    diagnostics,
    getAssetReferenceUris(assetManifestStore, uri),
    sub
  );
}

export function assetDiagnosticsTitle(
  diagnostics: readonly AssetDiagnostic[]
): string {
  if (diagnostics.length === 0) {
    return "";
  }

  const errors = diagnostics
    .map((diagnostic) => diagnostic.error)
    .filter((error): error is string => Boolean(error));
  if (errors.length > 0) {
    return Array.from(new Set(errors)).join("\n");
  }

  return `${diagnostics.length} runtime asset${
    diagnostics.length === 1 ? "" : "s"
  }`;
}

export function assetDiagnosticErrors(
  diagnostics: readonly AssetDiagnostic[]
): string[] {
  return Array.from(
    new Set(
      diagnostics
        .map((diagnostic) => diagnostic.error)
        .filter((error): error is string => Boolean(error))
    )
  );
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
