import type { AssetManifestEntry } from "@fnayr/assets";
import type { AssetManifestStore } from "./AssetManifestStore";

export type ProjectSceneAssetReferenceIssueKind = "temporary-uri";

export type ProjectSceneAssetReferenceIssue = {
  kind: ProjectSceneAssetReferenceIssueKind;
  path: string;
  uri: string;
  message: string;
};

export type NormalizeProjectSceneAssetReferencesResult<T = unknown> = {
  data: T;
  changed: number;
  issues: ProjectSceneAssetReferenceIssue[];
};

type AssetCatalogLookup = Pick<
  AssetManifestStore,
  "getEntryByUri" | "stableUriForEntry"
>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pathKey(path: readonly string[]): string {
  return path.length === 0 ? "$" : `$.${path.join(".")}`;
}

function isTemporaryOrMachineLocalUri(uri: string): boolean {
  const normalized = uri.trim();
  const lower = normalized.toLowerCase();
  return (
    lower.startsWith("blob:") ||
    lower.startsWith("file:") ||
    lower.startsWith("/api/") ||
    /^\/(users|volumes|home|tmp|var|private)\//i.test(normalized) ||
    /^[a-z]:[\\/]/i.test(normalized)
  );
}

function temporaryUriIssue(
  uri: string,
  path: readonly string[]
): ProjectSceneAssetReferenceIssue {
  return {
    kind: "temporary-uri",
    path: pathKey(path),
    uri,
    message: `Cannot save scene with temporary asset reference "${uri}". Import the asset into the project folder first.`,
  };
}

function stableUriForReference(
  catalog: AssetCatalogLookup,
  uri: string
): string {
  const entry: AssetManifestEntry | undefined = catalog.getEntryByUri(uri);
  return entry ? catalog.stableUriForEntry(entry) : uri;
}

function normalizeValue<T>(
  value: T,
  catalog: AssetCatalogLookup,
  path: string[],
  issues: ProjectSceneAssetReferenceIssue[]
): { value: T; changed: number } {
  if (Array.isArray(value)) {
    let changed = 0;
    let next: unknown[] | undefined;

    value.forEach((item, index) => {
      const result = normalizeValue(item, catalog, [...path, String(index)], issues);
      changed += result.changed;
      if (result.value !== item) {
        next ??= [...value];
        next[index] = result.value;
      }
    });

    return {
      value: (next ?? value) as T,
      changed,
    };
  }

  if (!isRecord(value)) {
    return { value, changed: 0 };
  }

  let changed = 0;
  let next: Record<string, unknown> | undefined;
  const uri = value.uri;

  if (typeof uri === "string" && uri.length > 0) {
    if (isTemporaryOrMachineLocalUri(uri)) {
      issues.push(temporaryUriIssue(uri, [...path, "uri"]));
    } else if (!uri.startsWith("asset:")) {
      const stableUri = stableUriForReference(catalog, uri);
      if (stableUri !== uri) {
        next = { ...value, uri: stableUri };
        changed++;
      }
    }
  }

  for (const [key, child] of Object.entries(value)) {
    const result = normalizeValue(child, catalog, [...path, key], issues);
    changed += result.changed;
    if (result.value !== child) {
      next ??= { ...value };
      next[key] = result.value;
    }
  }

  return {
    value: (next ?? value) as T,
    changed,
  };
}

export function normalizeProjectSceneAssetReferencesForSave<T>(
  data: T,
  catalog: AssetCatalogLookup
): NormalizeProjectSceneAssetReferencesResult<T> {
  const issues: ProjectSceneAssetReferenceIssue[] = [];
  const result = normalizeValue(data, catalog, [], issues);
  return {
    data: result.value,
    changed: result.changed,
    issues,
  };
}
