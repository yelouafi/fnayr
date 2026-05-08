import type {
  ComponentRegistry,
  ComponentType,
  EcsWorld,
} from "@fnayr/ecs";

export type EntityNameResolver<R extends ComponentRegistry> = (
  entity: number,
  world: EcsWorld<R>
) => string | undefined;

export type AssetUsageQuery<R extends ComponentRegistry> = {
  uris: readonly string[];
  sub?: string;
  getEntityName?: EntityNameResolver<R>;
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
