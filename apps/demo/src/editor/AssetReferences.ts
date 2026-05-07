import type { EcsWorld } from "../engine/ecs/world";
import type { renderingRegistry } from "../engine/rendering/components";

type Registry = typeof renderingRegistry;
type ComponentType = keyof Registry & string;

export type AssetUsageQuery = {
  uris: readonly string[];
  sub?: string;
};

export type AssetUsage = {
  entity: number;
  entityName: string;
  componentType: ComponentType;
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

export function findAssetUsages(
  world: EcsWorld<Registry>,
  query: AssetUsageQuery
): AssetUsage[] {
  const uris = new Set(query.uris.filter(Boolean));
  if (uris.size === 0) {
    return [];
  }

  const usages: AssetUsage[] = [];
  const componentTypes = Object.keys(world.registry) as ComponentType[];

  world.forEachEntity((entity) => {
    const meta = world.getComponent(entity, "Meta") as
      | { name?: string }
      | undefined;
    const entityName = meta?.name?.trim() || `Entity ${entity}`;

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

export function findAssetUsageNames(
  world: EcsWorld<Registry>,
  query: AssetUsageQuery
): string[] {
  return Array.from(
    new Set(findAssetUsages(world, query).map((usage) => usage.entityName))
  );
}
