import { AssetManager, type AssetEntry, type SlotEntry } from "@fnayr/assets";
import type { AssetManifestStore } from "@fnayr/editor-assets";

export type AssetDiagnosticStatus = "loading" | "ready" | "error";

export type AssetDiagnostic = {
  entity: number;
  componentType: string;
  path: string[];
  pathKey: string;
  label: string;
  key: string;
  type: string;
  uri: string;
  sub?: string;
  resolvedUri: string;
  status: AssetDiagnosticStatus;
  slotStatus: SlotEntry["status"];
  cacheStatus: AssetEntry["status"] | "missing" | "untracked";
  refCount: number | null;
  error: string | null;
};

type RetryFailed = (key: string) => void;

type AssetDiagnosticsStoreOptions = {
  slots: Map<string, SlotEntry>;
  assetManager: AssetManager;
  assetManifestStore: AssetManifestStore;
  retryFailed: RetryFailed;
};

function parseSlotKey(
  key: string
): { entity: number; componentType: string; pathKey: string } | undefined {
  const firstColon = key.indexOf(":");
  if (firstColon < 0) {
    return undefined;
  }

  const secondColon = key.indexOf(":", firstColon + 1);
  const entity = Number(key.slice(0, firstColon));
  if (!Number.isInteger(entity)) {
    return undefined;
  }

  return {
    entity,
    componentType:
      secondColon < 0
        ? key.slice(firstColon + 1)
        : key.slice(firstColon + 1, secondColon),
    pathKey: secondColon < 0 ? "" : key.slice(secondColon + 1),
  };
}

function labelFromPath(slot: SlotEntry): string {
  if (slot.pathKey === "$" || slot.path.length === 0) {
    return slot.type;
  }

  const last = slot.path[slot.path.length - 1];
  if (last) {
    return last;
  }
  return slot.pathKey;
}

function statusFromSlot(
  slot: SlotEntry,
  entry: AssetEntry | undefined
): AssetDiagnosticStatus {
  if (slot.status === "failed" || entry?.status === "error") {
    return "error";
  }
  if (slot.status === "active" && entry?.status === "ready") {
    return "ready";
  }
  return "loading";
}

function errorFromSlot(
  slot: SlotEntry,
  entry: AssetEntry | undefined,
  resolvedUri: string
): string | null {
  if (entry?.status === "error") {
    return entry.error?.message ?? "Asset failed to load";
  }
  if (slot.status !== "failed") {
    return null;
  }
  if (slot.key === "") {
    return `No loader registered for asset type "${slot.type}"`;
  }
  if (slot.uri.startsWith("asset:") && resolvedUri === slot.uri) {
    return `No manifest entry for ${slot.uri}`;
  }
  return "Asset failed to load";
}

function cacheStatus(
  slot: SlotEntry,
  entry: AssetEntry | undefined
): AssetDiagnostic["cacheStatus"] {
  if (slot.key === "") {
    return "untracked";
  }
  return entry?.status ?? "missing";
}

export class AssetDiagnosticsStore {
  private readonly slots: Map<string, SlotEntry>;
  private readonly assetManager: AssetManager;
  private readonly assetManifestStore: AssetManifestStore;
  private readonly retryFailed: RetryFailed;
  private readonly listeners = new Set<() => void>();
  private version = 0;
  private signature = "";

  constructor(options: AssetDiagnosticsStoreOptions) {
    this.slots = options.slots;
    this.assetManager = options.assetManager;
    this.assetManifestStore = options.assetManifestStore;
    this.retryFailed = options.retryFailed;
  }

  subscribe = (callback: () => void): (() => void) => {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  };

  getSnapshot = (): number => {
    return this.version;
  };

  tick(): void {
    const next = this.createSignature();
    if (next === this.signature) {
      return;
    }
    this.signature = next;
    this.version++;
    for (const listener of this.listeners) {
      listener();
    }
  }

  getEntityDiagnostics(entity: number): AssetDiagnostic[] {
    return Array.from(this.collectDiagnostics()).filter(
      (diagnostic) => diagnostic.entity === entity
    );
  }

  getAllDiagnostics(): AssetDiagnostic[] {
    return Array.from(this.collectDiagnostics());
  }

  getDiagnosticsByStatus(status: AssetDiagnosticStatus): AssetDiagnostic[] {
    return Array.from(this.collectDiagnostics()).filter(
      (diagnostic) => diagnostic.status === status
    );
  }

  getDiagnosticsForUri(uri: string): AssetDiagnostic[] {
    return this.getDiagnosticsForUris([uri]);
  }

  getDiagnosticsForUris(
    uris: readonly string[],
    options: { sub?: string } = {}
  ): AssetDiagnostic[] {
    const candidates = new Set(uris.filter(Boolean));
    if (candidates.size === 0) {
      return [];
    }

    return Array.from(this.collectDiagnostics()).filter((diagnostic) => {
      if (
        !candidates.has(diagnostic.uri) &&
        !candidates.has(diagnostic.resolvedUri)
      ) {
        return false;
      }

      if (options.sub === undefined) {
        return true;
      }

      return (diagnostic.sub ?? "") === options.sub;
    });
  }

  retry(diagnostic: Pick<AssetDiagnostic, "key" | "type" | "uri">): void {
    const key =
      diagnostic.key || AssetManager.cacheKey(diagnostic.type, diagnostic.uri);
    this.retryFailed(key);
    this.tick();
  }

  dispose(): void {
    this.listeners.clear();
  }

  private createSignature(): string {
    return JSON.stringify(
      Array.from(this.collectDiagnostics(), (diagnostic) => ({
        entity: diagnostic.entity,
        key: diagnostic.key,
        componentType: diagnostic.componentType,
        pathKey: diagnostic.pathKey,
        type: diagnostic.type,
        uri: diagnostic.uri,
        sub: diagnostic.sub ?? "",
        resolvedUri: diagnostic.resolvedUri,
        status: diagnostic.status,
        slotStatus: diagnostic.slotStatus,
        cacheStatus: diagnostic.cacheStatus,
        refCount: diagnostic.refCount,
        error: diagnostic.error,
      }))
    );
  }

  private *collectDiagnostics(): Iterable<AssetDiagnostic> {
    const entries = Array.from(this.slots.entries()).sort(([left], [right]) =>
      left.localeCompare(right)
    );

    for (const [slotKey, slot] of entries) {
      if (slot.status === "cleared") {
        continue;
      }

      const parsed = parseSlotKey(slotKey);
      if (!parsed) {
        continue;
      }

      const entry = slot.key ? this.assetManager.peek(slot.key) : undefined;
      const resolvedUri = this.assetManifestStore.resolveCatalogUri(slot.uri);
      yield {
        entity: parsed.entity,
        componentType: parsed.componentType,
        path: [...slot.path],
        pathKey: parsed.pathKey || slot.pathKey,
        label: labelFromPath(slot),
        key: slot.key,
        type: slot.type,
        uri: slot.uri,
        sub: slot.sub,
        resolvedUri,
        status: statusFromSlot(slot, entry),
        slotStatus: slot.status,
        cacheStatus: cacheStatus(slot, entry),
        refCount: entry?.refCount ?? null,
        error: errorFromSlot(slot, entry, resolvedUri),
      };
    }
  }
}
