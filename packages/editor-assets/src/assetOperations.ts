import type { ComponentRegistry, EcsWorld } from "@fnayr/ecs";
import type { EditorCommand } from "@fnayr/editor-core";
import {
  createClearAssetReferencesCommand,
  createReplaceAssetReferencesCommand,
} from "@fnayr/editor-core";
import type { AssetManifestEntry } from "@fnayr/assets";
import type { AssetManifestStore } from "./AssetManifestStore";
import type { ProjectFolder } from "./ProjectFolder";
import type { AssetType } from "./assetTypeDetection";
import { inferAssetType } from "./assetTypeDetection";
import type { ThumbnailInvalidator } from "./editorMaterialAssetLifecycle";

export type AssetCommandExecutor = (
  command: EditorCommand | null | undefined
) => boolean;

export type AssetReloader = (type: string, uris: string[]) => void;

export type AssetOperationContext<R extends ComponentRegistry> = {
  world: EcsWorld<R>;
  projectFolder: ProjectFolder;
  assetManifestStore: AssetManifestStore;
  thumbnailCache?: ThumbnailInvalidator;
  executeCommand?: AssetCommandExecutor;
  reloadAsset?: AssetReloader;
};

export type MoveProjectAssetResult = {
  sourcePath: string;
  targetPath: string;
  assetType: AssetType | null;
  previousUris: string[];
  nextUris: string[];
  renamedEntries: AssetManifestEntry[];
  replacedEntries: AssetManifestEntry[];
  manifestChanged: boolean;
  referencesChanged: boolean;
};

export type DeleteProjectAssetResult = {
  path: string;
  assetType: AssetType | null;
  uris: string[];
  removedEntries: AssetManifestEntry[];
  manifestChanged: boolean;
};

export type RewriteProjectAssetReferencesResult = {
  path: string;
  uris: string[];
  changed: boolean;
};

export function getStableUriForFile(
  assetManifestStore: AssetManifestStore,
  path: string
): string {
  const entry = assetManifestStore.getEntryByUri(path);
  return entry ? assetManifestStore.stableUriForEntry(entry) : path;
}

export function getAssetUrisForFile(
  assetManifestStore: AssetManifestStore,
  path: string
): string[] {
  return Array.from(
    new Set([path, getStableUriForFile(assetManifestStore, path)])
  );
}

export function assetTypeForFile(
  assetManifestStore: AssetManifestStore,
  path: string
): AssetType | null {
  const entry = assetManifestStore.getEntryByUri(path);
  return isAssetType(entry?.type) ? entry.type : inferAssetType(path);
}

function isAssetType(value: unknown): value is AssetType {
  return (
    value === "texture" ||
    value === "glb" ||
    value === "material" ||
    value === "videoClip" ||
    value === "audioClip"
  );
}

function fileNameForPath(path: string): string {
  return path.split("/").pop() ?? path;
}

function reloadAssetUris(
  reloadAsset: AssetReloader | undefined,
  type: AssetType | null,
  uris: string[]
): void {
  if (!reloadAsset || !type || uris.length === 0) {
    return;
  }
  reloadAsset(type, Array.from(new Set(uris.filter(Boolean))));
}

export async function moveProjectAsset<R extends ComponentRegistry>(
  context: AssetOperationContext<R>,
  sourcePath: string,
  targetPath: string
): Promise<MoveProjectAssetResult> {
  const {
    world,
    projectFolder,
    assetManifestStore,
    thumbnailCache,
    executeCommand,
    reloadAsset,
  } = context;
  const previousUris = getAssetUrisForFile(assetManifestStore, sourcePath);
  const assetType = assetTypeForFile(assetManifestStore, sourcePath);

  await projectFolder.renameFile(sourcePath, targetPath);
  thumbnailCache?.invalidate(sourcePath);
  thumbnailCache?.invalidate(targetPath);

  const replacedEntries = assetManifestStore.getEntriesByUri(targetPath);
  if (replacedEntries.length > 0) {
    assetManifestStore.removeEntriesByUri(targetPath);
  }
  const renamedEntries = assetManifestStore.renameUri(sourcePath, targetPath);
  const manifestChanged =
    renamedEntries.length > 0 || replacedEntries.length > 0;
  if (manifestChanged) {
    await assetManifestStore.save();
  }

  const referencesChanged =
    executeCommand?.(
      createReplaceAssetReferencesCommand(
        world,
        { uris: [sourcePath] },
        { uri: targetPath },
        `Update ${fileNameForPath(sourcePath)} references`
      )
    ) ?? false;

  const nextUris = getAssetUrisForFile(assetManifestStore, targetPath);
  reloadAssetUris(reloadAsset, assetType, [...previousUris, ...nextUris]);

  return {
    sourcePath,
    targetPath,
    assetType,
    previousUris,
    nextUris,
    renamedEntries,
    replacedEntries,
    manifestChanged,
    referencesChanged,
  };
}

export async function deleteProjectAsset<R extends ComponentRegistry>(
  context: AssetOperationContext<R>,
  path: string
): Promise<DeleteProjectAssetResult> {
  const { projectFolder, assetManifestStore, thumbnailCache, reloadAsset } =
    context;
  const assetType = assetTypeForFile(assetManifestStore, path);
  const uris = getAssetUrisForFile(assetManifestStore, path);
  const catalogEntries = assetManifestStore.getEntriesByUri(path);

  await projectFolder.deleteFile(path);
  thumbnailCache?.invalidate(path);

  const removedEntries =
    catalogEntries.length > 0 ? assetManifestStore.removeEntriesByUri(path) : [];
  const manifestChanged = removedEntries.length > 0;
  if (manifestChanged) {
    await assetManifestStore.save();
  }

  reloadAssetUris(reloadAsset, assetType, uris);

  return {
    path,
    assetType,
    uris,
    removedEntries,
    manifestChanged,
  };
}

export function replaceProjectAssetReferences<R extends ComponentRegistry>(
  context: Pick<
    AssetOperationContext<R>,
    "world" | "assetManifestStore" | "executeCommand"
  >,
  path: string,
  replacementUri: string
): RewriteProjectAssetReferencesResult {
  const uris = getAssetUrisForFile(context.assetManifestStore, path);
  const changed =
    context.executeCommand?.(
      createReplaceAssetReferencesCommand(
        context.world,
        { uris },
        { uri: replacementUri },
        `Replace ${fileNameForPath(path)} references`
      )
    ) ?? false;

  return { path, uris, changed };
}

export function clearProjectAssetReferences<R extends ComponentRegistry>(
  context: Pick<
    AssetOperationContext<R>,
    "world" | "assetManifestStore" | "executeCommand"
  >,
  path: string
): RewriteProjectAssetReferencesResult {
  const uris = getAssetUrisForFile(context.assetManifestStore, path);
  const changed =
    context.executeCommand?.(
      createClearAssetReferencesCommand(
        context.world,
        { uris },
        `Clear ${fileNameForPath(path)} references`
      )
    ) ?? false;

  return { path, uris, changed };
}
