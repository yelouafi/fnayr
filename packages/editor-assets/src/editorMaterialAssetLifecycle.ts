import type { ComponentRegistry, EcsWorld, Hierarchy } from "@fnayr/ecs";
import type { AssetManifestEntry, AssetManifest } from "@fnayr/assets";
import type { AssetManifestStore } from "./AssetManifestStore";
import type { ProjectFolder } from "./ProjectFolder";
import { findAssetUsages } from "@fnayr/editor-core";

export type EditorGeneratedMaterialOwner =
  | "default-scene"
  | "texture-drop"
  | "material-extract";

export type EditorGeneratedMaterialMeta = {
  editorGenerated: true;
  owner: EditorGeneratedMaterialOwner;
  protected?: true;
  cleanupOnUnused?: true;
};

export type EditorGeneratedMaterialAssetSnapshot = {
  path: string;
  stableUri: string;
  text: string;
  entry: AssetManifestEntry;
};

export type ThumbnailInvalidator = {
  invalidate(path: string): void;
};

type CleanupOptions<R extends ComponentRegistry = ComponentRegistry> = {
  world: EcsWorld<R>;
  projectFolder: ProjectFolder;
  assetManifestStore: AssetManifestStore;
  thumbnailCache?: ThumbnailInvalidator;
  snapshot: EditorGeneratedMaterialAssetSnapshot;
};

type CaptureOptions<R extends ComponentRegistry = ComponentRegistry> = {
  world: EcsWorld<R>;
  hierarchy: Hierarchy<R>;
  projectFolder: ProjectFolder;
  assetManifestStore: AssetManifestStore;
  entity: number;
};

type RestoreOptions = {
  projectFolder: ProjectFolder;
  assetManifestStore: AssetManifestStore;
  snapshot: EditorGeneratedMaterialAssetSnapshot;
};

export function editorGeneratedMaterialMeta(
  owner: EditorGeneratedMaterialOwner,
  options: { protected?: boolean; cleanupOnUnused?: boolean } = {}
): EditorGeneratedMaterialMeta {
  return {
    editorGenerated: true,
    owner,
    ...(options.protected ? { protected: true } : {}),
    ...(options.cleanupOnUnused ? { cleanupOnUnused: true } : {}),
  };
}

function cloneEntry(entry: AssetManifestEntry): AssetManifestEntry {
  if (typeof structuredClone === "function") {
    return structuredClone(entry);
  }
  return JSON.parse(JSON.stringify(entry)) as AssetManifestEntry;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isDisposableEditorGeneratedMaterial(
  entry: AssetManifestEntry | undefined
): entry is AssetManifestEntry {
  if (!entry || entry.type !== "material" || !isRecord(entry.meta)) {
    return false;
  }
  return (
    entry.meta.editorGenerated === true &&
    entry.meta.cleanupOnUnused === true &&
    entry.meta.protected !== true
  );
}

function materialUrisForEntry(
  assetManifestStore: AssetManifestStore,
  entry: AssetManifestEntry
): string[] {
  return [entry.uri, assetManifestStore.stableUriForEntry(entry)];
}

function getEntityTree<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  entity: number,
  entities = new Set<number>()
): Set<number> {
  if (!world.isAlive(entity) || entities.has(entity)) {
    return entities;
  }
  entities.add(entity);
  for (const child of hierarchy.getChildren(entity)) {
    getEntityTree(world, hierarchy, child, entities);
  }
  return entities;
}

function hasSceneUsage<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  assetManifestStore: AssetManifestStore,
  entry: AssetManifestEntry
): boolean {
  return (
    findAssetUsages(world, {
      uris: materialUrisForEntry(assetManifestStore, entry),
    }).length > 0
  );
}

function hasManifestDependencyUsage(
  assetManifestStore: AssetManifestStore,
  entry: AssetManifestEntry
): boolean {
  return assetManifestStore
    .findReferencesToUri(entry.uri)
    .some((ref) => ref.kind === "dependency");
}

function getSnapshotEntry(
  assetManifestStore: AssetManifestStore,
  snapshot: EditorGeneratedMaterialAssetSnapshot
): AssetManifestEntry | undefined {
  if (snapshot.stableUri.startsWith("asset:")) {
    return assetManifestStore.getEntry(snapshot.stableUri.slice("asset:".length));
  }
  return assetManifestStore.getEntryByUri(snapshot.path);
}

function setManifestEntry(
  assetManifestStore: AssetManifestStore,
  entry: AssetManifestEntry
): void {
  const manifest = assetManifestStore.manifest;
  const byId = manifest.assets.findIndex((asset) => asset.id === entry.id);
  const byUri = manifest.assets.findIndex((asset) => asset.uri === entry.uri);
  const index = byId >= 0 ? byId : byUri;
  const assets =
    index >= 0
      ? manifest.assets.map((asset, assetIndex) =>
          assetIndex === index ? cloneEntry(entry) : asset
        )
      : [...manifest.assets, cloneEntry(entry)];
  assetManifestStore.setManifest({
    ...(manifest as AssetManifest),
    assets,
  });
}

export async function captureEditorGeneratedMaterialAssetSnapshot(
  projectFolder: ProjectFolder,
  assetManifestStore: AssetManifestStore,
  entry: AssetManifestEntry
): Promise<EditorGeneratedMaterialAssetSnapshot | null> {
  if (!isDisposableEditorGeneratedMaterial(entry)) {
    return null;
  }

  try {
    const file = await projectFolder.getFile(entry.uri);
    return {
      path: entry.uri,
      stableUri: assetManifestStore.stableUriForEntry(entry),
      text: await file.text(),
      entry: cloneEntry(entry),
    };
  } catch {
    return null;
  }
}

export async function captureEntityEditorGeneratedMaterialAssets<
  R extends ComponentRegistry,
>({
  world,
  hierarchy,
  projectFolder,
  assetManifestStore,
  entity,
}: CaptureOptions<R>): Promise<EditorGeneratedMaterialAssetSnapshot[]> {
  const entityTree = getEntityTree(world, hierarchy, entity);
  const snapshots = new Map<string, EditorGeneratedMaterialAssetSnapshot>();

  for (const entry of assetManifestStore.manifest.assets) {
    if (!isDisposableEditorGeneratedMaterial(entry)) {
      continue;
    }

    const isUsedByEntityTree = findAssetUsages(world, {
      uris: materialUrisForEntry(assetManifestStore, entry),
    }).some((usage) => entityTree.has(usage.entity));
    if (!isUsedByEntityTree) {
      continue;
    }

    const snapshot = await captureEditorGeneratedMaterialAssetSnapshot(
      projectFolder,
      assetManifestStore,
      entry
    );
    if (snapshot) {
      snapshots.set(snapshot.path, snapshot);
    }
  }

  return Array.from(snapshots.values());
}

export async function cleanupEditorGeneratedMaterialAsset<
  R extends ComponentRegistry,
>({
  world,
  projectFolder,
  assetManifestStore,
  thumbnailCache,
  snapshot,
}: CleanupOptions<R>): Promise<boolean> {
  if (!projectFolder.isOpen) {
    return false;
  }

  const entry = getSnapshotEntry(assetManifestStore, snapshot);
  if (!isDisposableEditorGeneratedMaterial(entry)) {
    return false;
  }
  const entriesForPath = assetManifestStore.getEntriesByUri(entry.uri);
  if (
    entriesForPath.length !== 1 ||
    !isDisposableEditorGeneratedMaterial(entriesForPath[0])
  ) {
    return false;
  }
  if (
    hasSceneUsage(world, assetManifestStore, entry) ||
    hasManifestDependencyUsage(assetManifestStore, entry)
  ) {
    return false;
  }

  await projectFolder.deleteFile(entry.uri);
  thumbnailCache?.invalidate(entry.uri);
  assetManifestStore.removeEntriesByUri(entry.uri);
  await assetManifestStore.save();
  return true;
}

export async function cleanupEditorGeneratedMaterialAssets<
  R extends ComponentRegistry,
>(
  options: Omit<CleanupOptions<R>, "snapshot"> & {
    snapshots: readonly EditorGeneratedMaterialAssetSnapshot[];
  }
): Promise<boolean[]> {
  const results: boolean[] = [];
  for (const snapshot of options.snapshots) {
    results.push(
      await cleanupEditorGeneratedMaterialAsset({
        ...options,
        snapshot,
      })
    );
  }
  return results;
}

export async function restoreEditorGeneratedMaterialAsset({
  projectFolder,
  assetManifestStore,
  snapshot,
}: RestoreOptions): Promise<void> {
  if (!projectFolder.isOpen) {
    return;
  }
  await projectFolder.writeTextFile(
    snapshot.path,
    snapshot.text,
    "application/json"
  );
  setManifestEntry(assetManifestStore, snapshot.entry);
  await assetManifestStore.save();
}

export async function restoreEditorGeneratedMaterialAssets(
  options: Omit<RestoreOptions, "snapshot"> & {
    snapshots: readonly EditorGeneratedMaterialAssetSnapshot[];
  }
): Promise<void> {
  for (const snapshot of options.snapshots) {
    await restoreEditorGeneratedMaterialAsset({
      ...options,
      snapshot,
    });
  }
}
