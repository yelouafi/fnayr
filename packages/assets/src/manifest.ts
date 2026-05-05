import {
  defineSchema,
  materialize,
  s,
  type ValidationIssue,
} from "@fnayr/ecs";
import { AssetManager } from "./manager";
import type {
  AssetEntry,
  AssetUriResolver,
  AssetUriResolverContext,
} from "./types";

export type AssetRefDescriptor = {
  type: string;
  uri: string;
  sub?: string;
  options?: Record<string, unknown>;
};

export type AssetManifestDependency = {
  id?: string;
  type?: string;
  uri?: string;
  sub?: string;
  options?: Record<string, unknown>;
};

export type AssetManifestEntry = AssetRefDescriptor & {
  id: string;
  label: string;
  tags: string[];
  thumbnail?: string;
  dependencies: AssetManifestDependency[];
  meta: Record<string, unknown>;
};

export type AssetManifest = {
  version: number;
  assets: AssetManifestEntry[];
};

export type AssetManifestIssue = ValidationIssue;

export type AssetManifestParseOptions = {
  allowUnknownProperties?: boolean;
};

export type AssetManifestParseResult = {
  manifest: AssetManifest;
  issues: AssetManifestIssue[];
};

export type ResolvedAssetDependency = AssetRefDescriptor & {
  id?: string;
  label?: string;
};

export type AssetDependencyDiscoveryOptions = {
  recursive?: boolean;
  includeSelf?: boolean;
};

export type AssetGraphPreloadOptions = AssetDependencyDiscoveryOptions & {
  onMissingLoader?: "skip" | "throw";
  stableUriScheme?: string;
  uriMode?: "resolved" | "stable";
};

export type AssetGraphPreloadRequest = ResolvedAssetDependency & {
  key: string;
  requestUri: string;
  entry: AssetEntry;
};

export type AssetGraphPreloadMissing = ResolvedAssetDependency & {
  key: string;
  requestUri: string;
  reason: "missingLoader";
};

export type AssetGraphPreloadResult = {
  requested: AssetGraphPreloadRequest[];
  missing: AssetGraphPreloadMissing[];
  release(): void;
};

export type ManifestUriResolverOptions = {
  next?: AssetUriResolver;
  onUnknownId?: "throw" | "passthrough";
  scheme?: string;
  validateType?: boolean;
};

const AssetDependencySchema = defineSchema(
  s.object({
    id: s.optional(s.string({ minLength: 1 })),
    type: s.optional(s.string({ minLength: 1 })),
    uri: s.optional(s.string({ minLength: 1 })),
    sub: s.optional(s.string({ minLength: 1 })),
    options: s.optional(s.object({}, { allowUnknown: true })),
  })
);

const AssetManifestEntrySchema = defineSchema(
  s.object({
    id: s.string({ minLength: 1 }),
    type: s.string({ minLength: 1 }),
    uri: s.string({ minLength: 1 }),
    sub: s.optional(s.string({ minLength: 1 })),
    options: s.optional(s.object({}, { allowUnknown: true })),
    label: s.optional(s.string({ minLength: 1 })),
    tags: s.optional(s.array(s.string({ minLength: 1 }))),
    thumbnail: s.optional(s.string({ minLength: 1 })),
    dependencies: s.optional(s.array(AssetDependencySchema)),
    meta: s.optional(s.object({}, { allowUnknown: true })),
  })
);

export const AssetManifestSchema = defineSchema(
  s.object({
    version: s.number({ integer: true, min: 1, default: 1 }),
    assets: s.array(AssetManifestEntrySchema),
  })
);

type RawDependency = {
  id?: string;
  type?: string;
  uri?: string;
  sub?: string;
  options?: Record<string, unknown>;
};

type RawEntry = {
  id: string;
  type: string;
  uri: string;
  sub?: string;
  options?: Record<string, unknown>;
  label?: string;
  tags?: string[];
  thumbnail?: string;
  dependencies?: RawDependency[];
  meta?: Record<string, unknown>;
};

type RawManifest = {
  version: number;
  assets: unknown[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cloneOptions(
  options: unknown
): Record<string, unknown> | undefined {
  return isRecord(options) ? { ...options } : undefined;
}

function normalizeDependency(
  dependency: unknown
): AssetManifestDependency {
  const raw = isRecord(dependency) ? (dependency as RawDependency) : {};
  const normalized: AssetManifestDependency = {};
  if (typeof raw.id === "string") normalized.id = raw.id;
  if (typeof raw.type === "string") normalized.type = raw.type;
  if (typeof raw.uri === "string") normalized.uri = raw.uri;
  if (typeof raw.sub === "string") normalized.sub = raw.sub;
  const options = cloneOptions(raw.options);
  if (options) normalized.options = options;
  return normalized;
}

function normalizeEntry(entry: unknown): AssetManifestEntry {
  const raw = isRecord(entry) ? (entry as Partial<RawEntry>) : {};
  const id = typeof raw.id === "string" ? raw.id : "";
  const type = typeof raw.type === "string" ? raw.type : "";
  const uri = typeof raw.uri === "string" ? raw.uri : "";
  const normalized: AssetManifestEntry = {
    id,
    type,
    uri,
    label: typeof raw.label === "string" ? raw.label : id,
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter((tag): tag is string => typeof tag === "string")
      : [],
    dependencies: Array.isArray(raw.dependencies)
      ? raw.dependencies.map(normalizeDependency)
      : [],
    meta: isRecord(raw.meta) ? { ...raw.meta } : {},
  };

  if (typeof raw.sub === "string") normalized.sub = raw.sub;
  const options = cloneOptions(raw.options);
  if (options) normalized.options = options;
  if (typeof raw.thumbnail === "string") normalized.thumbnail = raw.thumbnail;

  return normalized;
}

function pushIssue(
  issues: AssetManifestIssue[],
  path: string,
  message: string
): void {
  issues.push({ path, message });
}

export function parseAssetManifest(
  input: unknown,
  options: AssetManifestParseOptions = {}
): AssetManifestParseResult {
  const materialized = materialize(AssetManifestSchema, input, {
    validation: {
      allowUnknownProperties: options.allowUnknownProperties,
    },
  });
  const raw = materialized.value as RawManifest;
  const issues: AssetManifestIssue[] = [...materialized.issues];

  const manifest: AssetManifest = {
    version: raw.version,
    assets: Array.isArray(raw.assets) ? raw.assets.map(normalizeEntry) : [],
  };

  const seenIds = new Map<string, number>();
  for (const [index, entry] of manifest.assets.entries()) {
    const previousIndex = seenIds.get(entry.id);
    if (previousIndex !== undefined) {
      pushIssue(
        issues,
        `$.assets[${index}].id`,
        `Duplicate asset id "${entry.id}" first used at $.assets[${previousIndex}].id`
      );
    } else {
      seenIds.set(entry.id, index);
    }
  }

  const ids = new Set(manifest.assets.map((entry) => entry.id));
  for (const [assetIndex, entry] of manifest.assets.entries()) {
    for (const [dependencyIndex, dependency] of entry.dependencies.entries()) {
      const path = `$.assets[${assetIndex}].dependencies[${dependencyIndex}]`;
      if (!dependency.id && (!dependency.type || !dependency.uri)) {
        pushIssue(
          issues,
          path,
          "Expected dependency to provide either id or type and uri"
        );
      }
      if (dependency.id && !ids.has(dependency.id)) {
        pushIssue(
          issues,
          `${path}.id`,
          `Unknown asset dependency id "${dependency.id}"`
        );
      }
    }
  }

  return { manifest, issues };
}

export function getAssetManifestEntry(
  manifest: AssetManifest,
  id: string
): AssetManifestEntry | undefined {
  return manifest.assets.find((entry) => entry.id === id);
}

export function resolveAssetManifestDependency(
  manifest: AssetManifest,
  dependency: AssetManifestDependency
): ResolvedAssetDependency | undefined {
  if (dependency.id) {
    const entry = getAssetManifestEntry(manifest, dependency.id);
    if (!entry) {
      return undefined;
    }
    const resolved: ResolvedAssetDependency = {
      id: entry.id,
      label: entry.label,
      type: entry.type,
      uri: entry.uri,
    };
    if (entry.sub !== undefined) resolved.sub = entry.sub;
    const options = cloneOptions(entry.options);
    if (options) resolved.options = options;
    return resolved;
  }

  if (!dependency.type || !dependency.uri) {
    return undefined;
  }

  const resolved: ResolvedAssetDependency = {
    type: dependency.type,
    uri: dependency.uri,
  };
  if (dependency.sub !== undefined) resolved.sub = dependency.sub;
  const options = cloneOptions(dependency.options);
  if (options) resolved.options = options;
  return resolved;
}

function dependencyKey(dependency: ResolvedAssetDependency): string {
  return `${dependency.type}::${dependency.uri}::${dependency.sub ?? ""}`;
}

function stableAssetUri(id: string, scheme = "asset"): string {
  return `${scheme}:${id}`;
}

export function collectAssetManifestDependencies(
  manifest: AssetManifest,
  idOrEntry: string | AssetManifestEntry,
  options: AssetDependencyDiscoveryOptions = {}
): ResolvedAssetDependency[] {
  const entry =
    typeof idOrEntry === "string"
      ? getAssetManifestEntry(manifest, idOrEntry)
      : idOrEntry;
  if (!entry) {
    return [];
  }

  const discovered: ResolvedAssetDependency[] = [];
  const seenDependencies = new Set<string>();
  const visitedEntries = new Set<string>();

  function append(resolved: ResolvedAssetDependency): void {
    const key = dependencyKey(resolved);
    if (seenDependencies.has(key)) {
      return;
    }
    seenDependencies.add(key);
    discovered.push(resolved);
  }

  function visit(current: AssetManifestEntry, includeCurrent: boolean): void {
    if (visitedEntries.has(current.id)) {
      return;
    }
    visitedEntries.add(current.id);

    if (includeCurrent) {
      append({
        id: current.id,
        label: current.label,
        type: current.type,
        uri: current.uri,
        sub: current.sub,
        options: cloneOptions(current.options),
      });
    }

    const resolvedDependencies: ResolvedAssetDependency[] = [];
    for (const dependency of current.dependencies) {
      const resolved = resolveAssetManifestDependency(manifest, dependency);
      if (!resolved) {
        continue;
      }
      resolvedDependencies.push(resolved);
      append(resolved);
    }

    if (!options.recursive) {
      return;
    }

    for (const resolved of resolvedDependencies) {
      if (resolved.id) {
        const next = getAssetManifestEntry(manifest, resolved.id);
        if (next) {
          visit(next, false);
        }
      }
    }
  }

  visit(entry, options.includeSelf === true);
  return discovered;
}

export function preloadAssetGraph(
  assetManager: AssetManager,
  manifest: AssetManifest,
  idOrEntry: string | AssetManifestEntry,
  options: AssetGraphPreloadOptions = {}
): AssetGraphPreloadResult {
  const stableScheme = options.stableUriScheme ?? "asset";
  const refs = collectAssetManifestDependencies(manifest, idOrEntry, {
    includeSelf: options.includeSelf ?? true,
    recursive: options.recursive ?? true,
  });
  const requested: AssetGraphPreloadRequest[] = [];
  const missing: AssetGraphPreloadMissing[] = [];
  let released = false;

  const release = (): void => {
    if (released) {
      return;
    }
    released = true;
    for (let index = requested.length - 1; index >= 0; index--) {
      assetManager.release(requested[index].key);
    }
  };

  for (const ref of refs) {
    const requestUri =
      options.uriMode === "stable" && ref.id
        ? stableAssetUri(ref.id, stableScheme)
        : ref.uri;
    const key = AssetManager.cacheKey(ref.type, requestUri);
    if (!assetManager.hasLoader(ref.type)) {
      const missingLoader: AssetGraphPreloadMissing = {
        ...ref,
        key,
        requestUri,
        reason: "missingLoader",
      };
      if (options.onMissingLoader === "throw") {
        release();
        throw new Error(
          `No loader registered for asset type "${ref.type}" while preloading asset graph`
        );
      }
      missing.push(missingLoader);
      continue;
    }

    const entry = assetManager.request(ref.type, requestUri, ref.options);
    requested.push({
      ...ref,
      key,
      requestUri,
      entry,
    });
  }

  return {
    requested,
    missing,
    release,
  };
}

export function createManifestUriResolver(
  manifest: AssetManifest,
  options: ManifestUriResolverOptions = {}
): AssetUriResolver {
  const scheme = options.scheme ?? "asset";
  const prefix = `${scheme}:`;
  const onUnknownId = options.onUnknownId ?? "throw";
  const validateType = options.validateType ?? true;

  return async (
    uri: string,
    context?: AssetUriResolverContext
  ): Promise<string> => {
    let resolvedUri = uri;

    if (uri.startsWith(prefix)) {
      const id = uri.slice(prefix.length);
      const entry = getAssetManifestEntry(manifest, id);
      if (!entry) {
        if (onUnknownId === "passthrough") {
          resolvedUri = uri;
        } else {
          throw new Error(`Unknown asset manifest id "${id}"`);
        }
      } else {
        if (
          validateType &&
          context?.type !== undefined &&
          context.type !== entry.type
        ) {
          throw new Error(
            `Asset manifest id "${id}" is type "${entry.type}", not "${context.type}"`
          );
        }
        resolvedUri = entry.uri;
      }
    }

    return options.next ? options.next(resolvedUri, context) : resolvedUri;
  };
}
