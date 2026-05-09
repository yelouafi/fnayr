import type {
  ComponentData,
  ComponentRegistry,
  ComponentType,
  EcsWorld,
} from "@fnayr/ecs";
import {
  createSetComponentSnapshotsCommand,
  type ComponentSnapshotEdit,
  type EditorCommand,
} from "./commands";

export type EntityNameResolver<R extends ComponentRegistry> = (
  entity: number,
  world: EcsWorld<R>
) => string | undefined;

export type AssetUsageQuery<R extends ComponentRegistry> = {
  uris: readonly string[];
  sub?: string;
  getEntityName?: EntityNameResolver<R>;
};

export type AssetReferenceQuery = {
  uris: readonly string[];
  sub?: string;
};

export type AssetUsage<R extends ComponentRegistry = ComponentRegistry> = {
  entity: number;
  entityName: string;
  componentType: ComponentType<R>;
  path: string[];
  pathKey: string;
  uri: string;
  sub?: string;
};

type AssetReferenceMatch = {
  path: string[];
  uri: string;
  sub?: string;
};

export type AssetReferenceReplacement = {
  uri: string;
  sub?: string;
};

export type AssetReferenceRewriteResult<T = unknown> = {
  value: T;
  count: number;
};

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return isObject(value) && !Array.isArray(value);
}

function pathKey(path: string[]): string {
  return path.length === 0 ? "$" : path.join(".");
}

function matchesSub(actual: unknown, expected: string | undefined): boolean {
  if (expected === undefined) {
    return true;
  }
  return (typeof actual === "string" ? actual : "") === expected;
}

function cloneValue<T>(value: T): T {
  if (value === undefined || value === null) {
    return value;
  }
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function matchesAssetReference(
  value: unknown,
  uris: ReadonlySet<string>,
  sub: string | undefined
): value is Record<string, unknown> & { uri: string } {
  return (
    isRecord(value) &&
    typeof value.uri === "string" &&
    uris.has(value.uri) &&
    matchesSub(value.sub, sub)
  );
}

function defaultEntityName<R extends ComponentRegistry>(
  entity: number,
  world: EcsWorld<R>
): string {
  const metaType = "Meta" as ComponentType<R>;
  const meta = world.hasComponent(entity, metaType)
    ? (world.getComponent(entity, metaType) as { name?: string } | undefined)
    : undefined;
  return meta?.name?.trim() || `Entity ${entity}`;
}

function collectAssetReferenceMatches(
  value: unknown,
  uris: ReadonlySet<string>,
  sub: string | undefined,
  path: string[] = [],
  seen = new WeakSet<object>()
): AssetReferenceMatch[] {
  if (!isObject(value)) {
    return [];
  }

  if (seen.has(value)) {
    return [];
  }
  seen.add(value);

  const matches: AssetReferenceMatch[] = [];
  if (isRecord(value) && typeof value.uri === "string") {
    if (uris.has(value.uri) && matchesSub(value.sub, sub)) {
      matches.push({
        path,
        uri: value.uri,
        sub: typeof value.sub === "string" ? value.sub : undefined,
      });
    }
  }

  for (const [key, child] of Object.entries(value)) {
    matches.push(
      ...collectAssetReferenceMatches(child, uris, sub, [...path, key], seen)
    );
  }

  return matches;
}

function rewriteAssetReferenceValue(
  value: unknown,
  uris: ReadonlySet<string>,
  sub: string | undefined,
  replacement: AssetReferenceReplacement | null
): AssetReferenceRewriteResult {
  if (!isObject(value)) {
    return { value, count: 0 };
  }

  if (Array.isArray(value)) {
    let count = 0;
    let changed = false;
    const next = value.map((item) => {
      const result = rewriteAssetReferenceValue(item, uris, sub, replacement);
      count += result.count;
      if (result.count > 0) {
        changed = true;
      }
      return result.value;
    });
    return { value: changed ? next : value, count };
  }

  const record = value as Record<string, unknown>;
  let count = 0;
  let changed = false;
  let next: Record<string, unknown> | undefined;

  if (matchesAssetReference(record, uris, sub)) {
    next = { ...record };
    if (replacement) {
      next.uri = replacement.uri;
      if (replacement.sub !== undefined) {
        next.sub = replacement.sub;
      } else {
        delete next.sub;
      }
    } else {
      next.uri = "";
      delete next.sub;
    }
    count++;
    changed = true;
  }

  for (const [key, child] of Object.entries(record)) {
    const result = rewriteAssetReferenceValue(child, uris, sub, replacement);
    count += result.count;
    if (result.count > 0) {
      if (!next) {
        next = { ...record };
      }
      next[key] = result.value;
      changed = true;
    }
  }

  return { value: changed ? next! : value, count };
}

export function replaceAssetReferencesInValue<T>(
  value: T,
  query: AssetReferenceQuery,
  replacement: AssetReferenceReplacement
): AssetReferenceRewriteResult<T> {
  const uris = new Set(query.uris.filter(Boolean));
  if (uris.size === 0 || replacement.uri.length === 0) {
    return { value, count: 0 };
  }

  const result = rewriteAssetReferenceValue(
    value,
    uris,
    query.sub,
    replacement
  );
  return { value: result.value as T, count: result.count };
}

export function clearAssetReferencesInValue<T>(
  value: T,
  query: AssetReferenceQuery
): AssetReferenceRewriteResult<T> {
  const uris = new Set(query.uris.filter(Boolean));
  if (uris.size === 0) {
    return { value, count: 0 };
  }

  const result = rewriteAssetReferenceValue(value, uris, query.sub, null);
  return { value: result.value as T, count: result.count };
}

export function findAssetUsages<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  query: AssetUsageQuery<R>
): AssetUsage<R>[] {
  const uris = new Set(query.uris.filter(Boolean));
  if (uris.size === 0) {
    return [];
  }

  const usages: AssetUsage<R>[] = [];
  const componentTypes = Object.keys(world.registry) as ComponentType<R>[];

  world.forEachEntity((entity) => {
    const entityName =
      query.getEntityName?.(entity, world) ?? defaultEntityName(entity, world);

    for (const componentType of componentTypes) {
      if (!world.hasComponent(entity, componentType)) {
        continue;
      }

      const component = world.getComponent(entity, componentType);
      for (const match of collectAssetReferenceMatches(
        component,
        uris,
        query.sub
      )) {
        usages.push({
          entity,
          entityName,
          componentType,
          path: match.path,
          pathKey: pathKey(match.path),
          uri: match.uri,
          sub: match.sub,
        });
      }
    }
  });

  return usages;
}

export function findAssetUsageNames<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  query: AssetUsageQuery<R>
): string[] {
  return Array.from(
    new Set(findAssetUsages(world, query).map((usage) => usage.entityName))
  );
}

function createAssetReferenceRewriteCommand<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  query: AssetUsageQuery<R>,
  rewrite: (value: unknown) => AssetReferenceRewriteResult,
  label: string
): EditorCommand | null {
  const edits: ComponentSnapshotEdit<R>[] = [];
  const componentTypes = Object.keys(world.registry) as ComponentType<R>[];

  world.forEachEntity((entity) => {
    for (const componentType of componentTypes) {
      if (!world.hasComponent(entity, componentType)) {
        continue;
      }

      const previous = cloneValue(world.getComponent(entity, componentType));
      const result = rewrite(previous);
      if (result.count === 0) {
        continue;
      }

      edits.push({
        entity,
        type: componentType,
        previous: {
          exists: true,
          data: previous as ComponentData<R, typeof componentType>,
        },
        next: {
          exists: true,
          data: result.value as ComponentData<R, typeof componentType>,
        },
      });
    }
  });

  return createSetComponentSnapshotsCommand(world, edits, label);
}

export function createReplaceAssetReferencesCommand<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  query: AssetUsageQuery<R>,
  replacement: AssetReferenceReplacement,
  label = "Replace Asset References"
): EditorCommand | null {
  return createAssetReferenceRewriteCommand(
    world,
    query,
    (value) => replaceAssetReferencesInValue(value, query, replacement),
    label
  );
}

export function createClearAssetReferencesCommand<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  query: AssetUsageQuery<R>,
  label = "Clear Asset References"
): EditorCommand | null {
  return createAssetReferenceRewriteCommand(
    world,
    query,
    (value) => clearAssetReferencesInValue(value, query),
    label
  );
}
