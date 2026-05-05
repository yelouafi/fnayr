import type {
  Commands,
  ComponentRegistry,
  SchemaLike,
  System,
  World,
} from "@fnayr/ecs";
import { AssetManager } from "./manager";

/* ------------------------------------------------------------------ */
/*  SlotEntry                                                          */
/* ------------------------------------------------------------------ */

export type SlotEntry = {
  key: string;
  componentType: string;
  path: string[];
  pathKey: string;
  type: string;
  uri: string;
  options?: Record<string, unknown>;
  version: number;
  sub?: string;
  status: "pending" | "active" | "failed" | "cleared";
  clearOnPending: boolean;
  removeOnClear?: boolean;
};

/* ------------------------------------------------------------------ */
/*  Schema-walking helper: find asset-ref paths in component schemas  */
/* ------------------------------------------------------------------ */

export function findAssetRefPaths(
  registry: Record<string, SchemaLike>,
): Map<string, string[][]> {
  const result = new Map<string, string[][]>();

  function walk(schema: SchemaLike, path: string[]): string[][] {
    if (schema.meta?.kind === "assetRef") return [path];
    if (schema.type === "object") {
      const obj = schema as unknown as { properties: Record<string, SchemaLike> };
      const found: string[][] = [];
      for (const [key, propSchema] of Object.entries(obj.properties)) {
        found.push(...walk(propSchema, [...path, key]));
      }
      return found;
    }
    if (schema.type === "optional") {
      const opt = schema as unknown as { inner: SchemaLike };
      return walk(opt.inner, path);
    }
    if (schema.type === "taggedUnion") {
      const tu = schema as unknown as { variants: Record<string, SchemaLike> };
      const seen = new Set<string>();
      const found: string[][] = [];
      for (const variantSchema of Object.values(tu.variants)) {
        for (const p of walk(variantSchema, path)) {
          const key = p.join(".");
          if (!seen.has(key)) {
            seen.add(key);
            found.push(p);
          }
        }
      }
      return found;
    }
    // Skip array, tuple, map
    return [];
  }

  for (const [componentType, schema] of Object.entries(registry)) {
    const paths = walk(schema as SchemaLike, []);
    if (paths.length > 0) {
      result.set(componentType, paths);
    }
  }
  return result;
}

export function assetRefPathKey(path: string[]): string {
  return path.length === 0 ? "$" : path.join(".");
}

export function assetSlotKey(
  entity: number,
  componentType: string,
  path: string[],
): string {
  return `${entity}:${componentType}:${assetRefPathKey(path)}`;
}

function parseAssetSlotKey(
  slotKey: string,
): { entity: number; componentType: string; pathKey: string } | undefined {
  const firstColon = slotKey.indexOf(":");
  if (firstColon < 0) {
    return undefined;
  }
  const secondColon = slotKey.indexOf(":", firstColon + 1);
  const entity = Number(slotKey.substring(0, firstColon));
  if (!Number.isInteger(entity)) {
    return undefined;
  }
  if (secondColon < 0) {
    return {
      entity,
      componentType: slotKey.substring(firstColon + 1),
      pathKey: "",
    };
  }
  return {
    entity,
    componentType: slotKey.substring(firstColon + 1, secondColon),
    pathKey: slotKey.substring(secondColon + 1),
  };
}

export function getNestedValue(obj: unknown, path: string[]): unknown {
  let current: unknown = obj;
  for (const key of path) {
    if (current == null) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/* ------------------------------------------------------------------ */
/*  createAssetRequestSystem                                          */
/* ------------------------------------------------------------------ */

export function createAssetRequestSystem<R extends ComponentRegistry>(
  assetManager: AssetManager,
  slots: Map<string, SlotEntry>,
  registry: Record<string, SchemaLike>,
  options?: {
    onLoadingStats?: (stats: { pending: number; ready: number; failed: number; total: number }) => void;
  },
): System<R> & { retryFailed(key: string): void } {
  // Pre-compute asset-ref paths per component type
  const assetRefPaths = findAssetRefPaths(registry);

  function extractRef(
    entity: number,
    componentType: string,
    path: string[],
    world: World<R>,
  ): { type: string; uri: string; sub?: string; options?: Record<string, unknown> } | undefined {
    const component = world.getComponent(entity, componentType as any);
    if (!component) return undefined;
    const ref = getNestedValue(component, path);
    if (!ref) return undefined;
    return ref as { type: string; uri: string; sub?: string; options?: Record<string, unknown> };
  }

  function handleAdded(
    entity: number,
    componentType: string,
    path: string[],
    world: World<R>,
  ): void {
    const ref = extractRef(entity, componentType, path, world);
    if (!ref) return;
    const pathKey = assetRefPathKey(path);
    const sk = assetSlotKey(entity, componentType, path);

    if (!ref.uri) {
      // Empty URI on add: skip (no slot created)
      return;
    }

    if (!assetManager.hasLoader(ref.type)) {
      console.warn(
        `No loader registered for asset type "${ref.type}" (entity ${entity}, component ${componentType})`,
      );
      slots.set(sk, {
        key: "",
        componentType,
        path: [...path],
        pathKey,
        type: ref.type,
        uri: ref.uri,
        options: ref.options,
        version: 0,
        sub: ref.sub,
        status: "failed",
        clearOnPending: false,
      });
      return;
    }

    const cacheKey = AssetManager.cacheKey(ref.type, ref.uri);
    const entry = assetManager.request(ref.type, ref.uri, ref.options);
    slots.set(sk, {
      key: cacheKey,
      componentType,
      path: [...path],
      pathKey,
      type: ref.type,
      uri: ref.uri,
      options: ref.options,
      version: 0,
      sub: ref.sub,
      status: entry.status === "error" ? "failed" : "pending",
      clearOnPending: false,
    });
  }

  function markSlotCleared(sk: string): void {
    const slot = slots.get(sk);
    if (!slot) {
      return;
    }
    if (slot.key !== "") {
      assetManager.release(slot.key);
    }
    slot.key = "";
    slot.status = "cleared";
    slot.clearOnPending = true;
    slot.removeOnClear = true;
    slot.version++;
  }

  function handleUpdated(
    entity: number,
    componentType: string,
    path: string[],
    world: World<R>,
  ): void {
    const ref = extractRef(entity, componentType, path, world);
    const sk = assetSlotKey(entity, componentType, path);
    if (!ref) {
      // Variant switched away from this asset-bearing path.
      markSlotCleared(sk);
      return;
    }
    const existing = slots.get(sk);

    // No existing slot → treat like getAdded
    if (!existing) {
      handleAdded(entity, componentType, path, world);
      return;
    }

    if (existing.status === "cleared") {
      slots.delete(sk);
      handleAdded(entity, componentType, path, world);
      return;
    }

    existing.removeOnClear = false;

    // URI became empty → schedule cleanup
    if (!ref.uri) {
      markSlotCleared(sk);
      return;
    }

    const newCacheKey = assetManager.hasLoader(ref.type)
      ? AssetManager.cacheKey(ref.type, ref.uri)
      : "";

    // Branch A: cache key changed
    if (newCacheKey !== existing.key) {
      if (existing.key !== "") {
        assetManager.release(existing.key);
      }
      const wasActive = existing.status === "active";
      if (!assetManager.hasLoader(ref.type)) {
        console.warn(
          `No loader registered for asset type "${ref.type}" (entity ${entity}, component ${componentType})`,
        );
        existing.key = "";
        existing.type = ref.type;
        existing.uri = ref.uri;
        existing.options = ref.options;
        existing.sub = ref.sub;
        existing.status = "failed";
        existing.version++;
        existing.clearOnPending = wasActive;
        return;
      }
      const entry = assetManager.request(ref.type, ref.uri, ref.options);
      existing.key = newCacheKey;
      existing.type = ref.type;
      existing.uri = ref.uri;
      existing.options = ref.options;
      existing.sub = ref.sub;
      existing.status = entry.status === "error" ? "failed" : "pending";
      existing.version++;
      existing.clearOnPending = wasActive;
      return;
    }

    // Branch B: same key, sub changed
    if (ref.sub !== existing.sub) {
      existing.sub = ref.sub;
      existing.version++;
      if (existing.status === "active") {
        existing.status = "pending";
        existing.clearOnPending = true;
      }
      return;
    }

    // Branch C: same key+sub, peek missing due to invalidate
    if (existing.key !== "" && !assetManager.peek(existing.key)) {
      assetManager.request(ref.type, ref.uri, ref.options);
      existing.status = "pending";
      existing.version++;
      existing.clearOnPending = false;
      return;
    }

    // Branch D: same key+sub, cache exists or key==""
    if (existing.key === "") {
      // Re-check if loader became available
      if (assetManager.hasLoader(ref.type)) {
        const ck = AssetManager.cacheKey(ref.type, ref.uri);
        assetManager.request(ref.type, ref.uri, ref.options);
        existing.key = ck;
        existing.status = "pending";
        existing.version++;
        existing.clearOnPending = false;
      } else {
        // Still no loader — update tracked metadata if URI/options/sub changed
        const uriChanged = ref.uri !== existing.uri;
        const subChanged = ref.sub !== existing.sub;
        if (uriChanged || subChanged) {
          existing.uri = ref.uri;
          existing.options = ref.options;
          existing.sub = ref.sub;
          existing.type = ref.type;
          existing.version++;
        }
      }
    }
  }

  const system = ((world: World<R>, _dt: number, _commands: Commands<R>) => {
    // Process each asset-bearing component type
    for (const [componentType, paths] of assetRefPaths) {
      // Handle added
      for (const entity of world.getAdded(componentType as any)) {
        for (const path of paths) {
          handleAdded(entity, componentType, path, world);
        }
      }

      // Handle updated
      for (const entity of world.getUpdated(componentType as any)) {
        for (const path of paths) {
          handleUpdated(entity, componentType, path, world);
        }
      }

      // Handle removed
      for (const entity of world.getRemoved(componentType as any)) {
        for (const path of paths) {
          const sk = assetSlotKey(entity, componentType, path);
          const slot = slots.get(sk);
          if (slot) {
            if (slot.key !== "") {
              assetManager.release(slot.key);
            }
            slots.delete(sk);
          }
        }
      }
    }

    // Dead-entity prune
    for (const [sk, slot] of slots) {
      const parsed = parseAssetSlotKey(sk);
      if (!parsed || !world.isAlive(parsed.entity)) {
        if (slot.key !== "") {
          assetManager.release(slot.key);
        }
        slots.delete(sk);
      }
    }

    // Compute loading stats
    let pending = 0;
    let ready = 0;
    let failed = 0;
    for (const slot of slots.values()) {
      switch (slot.status) {
        case "cleared":
          break;
        case "pending":
          pending++;
          break;
        case "active":
          ready++;
          break;
        case "failed":
          failed++;
          break;
      }
    }
    const total = pending + ready + failed;
    if (options?.onLoadingStats) {
      options.onLoadingStats({ pending, ready, failed, total });
    }
  }) as System<R> & { retryFailed(key: string): void };

  system.retryFailed = (key: string) => {
    assetManager.invalidate(key);
    for (const [, slot] of slots) {
      if (slot.status !== "failed") continue;
      const matches =
        slot.key === key ||
        (slot.key === "" && AssetManager.cacheKey(slot.type, slot.uri) === key);
      if (matches && assetManager.hasLoader(slot.type)) {
        const ck = AssetManager.cacheKey(slot.type, slot.uri);
        assetManager.request(slot.type, slot.uri, slot.options);
        slot.key = ck;
        slot.status = "pending";
        slot.version++;
      }
    }
  };

  return system;
}

/* ------------------------------------------------------------------ */
/*  AssetResolver & createAssetResolveSystem                          */
/* ------------------------------------------------------------------ */

export type AssetReadyHandler<R extends ComponentRegistry, Ctx = unknown> = (
  entity: number,
  asset: unknown,
  slot: SlotEntry,
  world: World<R>,
  ctx: Ctx,
) => void;

export type AssetClearHandler<R extends ComponentRegistry, Ctx = unknown> = (
  entity: number,
  world: World<R>,
  ctx: Ctx,
  slot?: SlotEntry,
) => void;

export type ComponentSyncHandler<R extends ComponentRegistry, Ctx = unknown> = (
  entity: number,
  world: World<R>,
  ctx: Ctx,
) => void;

export interface AssetTypeHandler<R extends ComponentRegistry, Ctx = unknown> {
  componentType: string;
  onReady: AssetReadyHandler<R, Ctx>;
  onClear?: AssetClearHandler<R, Ctx>;
  onAdded?: ComponentSyncHandler<R, Ctx>;
  onUpdated?: ComponentSyncHandler<R, Ctx>;
  onRemoved?: ComponentSyncHandler<R, Ctx>;
  filter?: (entity: number, world: World<R>) => boolean;
  slotFilter?: (slot: SlotEntry, entity: number, world: World<R>) => boolean;
}

export class AssetResolver<R extends ComponentRegistry, Ctx = unknown> {
  private handlers: AssetTypeHandler<R, Ctx>[] = [];

  register(handler: AssetTypeHandler<R, Ctx>): void {
    this.handlers.push(handler);
  }

  getHandlers(): ReadonlyArray<AssetTypeHandler<R, Ctx>> {
    return this.handlers;
  }

  getHandlersForComponent(componentType: string): AssetTypeHandler<R, Ctx>[] {
    return this.handlers.filter((h) => h.componentType === componentType);
  }
}

/**
 * Creates a single system that resolves pending asset slots via peek().
 */
export function createAssetResolveSystem<R extends ComponentRegistry, Ctx>(
  assetManager: AssetManager,
  ctx: Ctx,
  slots: Map<string, SlotEntry>,
  resolver: AssetResolver<R, Ctx>,
): System<R> {
  return (world: World<R>, _dt: number, _commands: Commands<R>) => {
    const handlers = resolver.getHandlers();

    const shouldRunHandler = (
      handler: AssetTypeHandler<R, Ctx>,
      entity: number,
      slot: SlotEntry,
    ): boolean => {
      if (handler.filter && !handler.filter(entity, world)) {
        return false;
      }
      if (handler.slotFilter && !handler.slotFilter(slot, entity, world)) {
        return false;
      }
      return true;
    };

    // 1. Pre-clear pass: slots with clearOnPending or cleared tombstones
    for (const [sk, slot] of slots) {
      const needsClear =
        slot.status === "cleared" ||
        ((slot.status === "pending" || slot.status === "failed") &&
          slot.clearOnPending);
      if (needsClear) {
        const parsed = parseAssetSlotKey(sk);
        if (
          !parsed ||
          !world.isAlive(parsed.entity) ||
          !world.hasComponent(parsed.entity, parsed.componentType as any)
        ) {
          slots.delete(sk);
          continue;
        }
        const matchingHandlers = resolver.getHandlersForComponent(parsed.componentType);
        for (const handler of matchingHandlers) {
          if (!shouldRunHandler(handler, parsed.entity, slot)) continue;
          if (handler.onClear) {
            handler.onClear(parsed.entity, world, ctx, slot);
          }
        }
        if (slot.status === "cleared" || slot.removeOnClear) {
          slots.delete(sk);
        } else {
          slot.clearOnPending = false;
        }
      }
    }

    // 2. Resolve pending slots via peek()
    for (const [sk, slot] of slots) {
      if (slot.status !== "pending") continue;
      if (slot.key === "") continue;

      const parsed = parseAssetSlotKey(sk);
      if (!parsed) continue;

      if (
        !world.isAlive(parsed.entity) ||
        !world.hasComponent(parsed.entity, parsed.componentType as any)
      ) continue;

      const entry = assetManager.peek(slot.key);
      if (!entry) continue;

      if (entry.status === "ready") {
        const matchingHandlers = resolver.getHandlersForComponent(parsed.componentType);
        let handled = false;
        for (const handler of matchingHandlers) {
          if (!shouldRunHandler(handler, parsed.entity, slot)) continue;
          handler.onReady(parsed.entity, entry.asset, slot, world, ctx);
          handled = true;
        }
        if (handled || matchingHandlers.length === 0) {
          slot.status = "active";
        }
      } else if (entry.status === "error") {
        slot.status = "failed";
      }
    }

    // 3. Component sync callbacks (onAdded/onUpdated/onRemoved)
    for (const handler of handlers) {
      if (handler.onAdded) {
        for (const entity of world.getAdded(handler.componentType as any)) {
          handler.onAdded(entity, world, ctx);
        }
      }
      if (handler.onUpdated) {
        for (const entity of world.getUpdated(handler.componentType as any)) {
          handler.onUpdated(entity, world, ctx);
        }
      }
      if (handler.onRemoved) {
        for (const entity of world.getRemoved(handler.componentType as any)) {
          handler.onRemoved(entity, world, ctx);
        }
      }
    }
  };
}
