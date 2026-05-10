import {
  cloneStandardMaterialData,
  type MaterialAssetRefData,
  type MaterialGraphData,
  type StandardMaterialData,
  stringifyMaterialAsset,
} from "@fnayr/three-engine";
import type { AssetManifestStore } from "./AssetManifestStore";
import type { ProjectFolder } from "./ProjectFolder";
import { editorGeneratedMaterialMeta } from "./editorMaterialAssetLifecycle";
import { materialAssetFromStandardMaterial } from "./materialAssetFiles";

export type EditorMaterialAssetKey = "box" | "ground" | "default";

export type EditorMaterialAssetSpec = {
  key: EditorMaterialAssetKey;
  label: string;
  path: string;
  fallbackStableUri: string;
  material: StandardMaterialData;
};

export const editorMaterialAssetSpecs = {
  box: {
    key: "box",
    label: "Box Material",
    path: "materials/box.material.json",
    fallbackStableUri: "asset:materials-box-material",
    material: {
      kind: "standard",
      color: [0.9, 0.15, 0.15, 1],
      roughness: 0.5,
      metalness: 0,
    },
  },
  ground: {
    key: "ground",
    label: "Ground Material",
    path: "materials/ground.material.json",
    fallbackStableUri: "asset:materials-ground-material",
    material: {
      kind: "standard",
      color: [0.2, 0.7, 0.2, 1],
      roughness: 0.5,
      metalness: 0,
    },
  },
  default: {
    key: "default",
    label: "Default Material",
    path: "materials/default.material.json",
    fallbackStableUri: "asset:materials-default-material",
    material: {
      kind: "standard",
      color: [0.8, 0.8, 0.8, 1],
      roughness: 0.5,
      metalness: 0,
    },
  },
} satisfies Record<EditorMaterialAssetKey, EditorMaterialAssetSpec>;

export type EditorMaterialGraphs = Record<
  EditorMaterialAssetKey,
  MaterialGraphData
>;

export type EditorMaterialGraphOptions = {
  allowMissingCatalogRef?: boolean;
};

function materialRef(uri: string): MaterialAssetRefData {
  return {
    kind: "material",
    type: "material",
    uri,
  };
}

function stableIdFromUri(uri: string): string | undefined {
  return uri.startsWith("asset:") ? uri.slice("asset:".length) : undefined;
}

function manifestSnapshot(assetManifestStore: AssetManifestStore): string {
  return JSON.stringify(assetManifestStore.manifest);
}

async function fileExists(
  projectFolder: ProjectFolder,
  path: string
): Promise<boolean> {
  try {
    await projectFolder.getFile(path);
    return true;
  } catch {
    return false;
  }
}

export function getEditorMaterialGraph(
  assetManifestStore: AssetManifestStore,
  key: EditorMaterialAssetKey,
  projectOpen = true,
  options: EditorMaterialGraphOptions = {}
): MaterialGraphData {
  const spec = editorMaterialAssetSpecs[key];
  if (!projectOpen) {
    return cloneStandardMaterialData(spec.material);
  }

  const stableId = stableIdFromUri(spec.fallbackStableUri);
  if (stableId && assetManifestStore.getEntry(stableId)) {
    return materialRef(spec.fallbackStableUri);
  }

  const stableUri = assetManifestStore.getStableUriForPath(spec.path);
  if (stableUri) {
    return materialRef(stableUri);
  }

  if (options.allowMissingCatalogRef) {
    return materialRef(spec.fallbackStableUri);
  }

  return cloneStandardMaterialData(spec.material);
}

export function getEditorMaterialGraphs(
  assetManifestStore: AssetManifestStore,
  projectOpen = true,
  options: EditorMaterialGraphOptions = {}
): EditorMaterialGraphs {
  return {
    box: getEditorMaterialGraph(
      assetManifestStore,
      "box",
      projectOpen,
      options
    ),
    ground: getEditorMaterialGraph(
      assetManifestStore,
      "ground",
      projectOpen,
      options
    ),
    default: getEditorMaterialGraph(
      assetManifestStore,
      "default",
      projectOpen,
      options
    ),
  };
}

export async function ensureEditorMaterialAssets(
  projectFolder: ProjectFolder,
  assetManifestStore: AssetManifestStore
): Promise<EditorMaterialGraphs> {
  if (!projectFolder.isOpen) {
    return getEditorMaterialGraphs(assetManifestStore, false);
  }

  let manifestChanged = false;
  for (const spec of Object.values(editorMaterialAssetSpecs)) {
    const stableId = stableIdFromUri(spec.fallbackStableUri);
    const stableEntry = stableId
      ? assetManifestStore.getEntry(stableId)
      : undefined;
    const path = stableEntry?.uri ?? spec.path;

    if (!(await fileExists(projectFolder, path))) {
      await projectFolder.writeTextFile(
        path,
        stringifyMaterialAsset(materialAssetFromStandardMaterial(spec.material)),
        "application/json"
      );
    }

    if (!stableEntry) {
      const before = manifestSnapshot(assetManifestStore);
      assetManifestStore.upsertImportedAsset({
        uri: spec.path,
        type: "material",
        label: spec.label,
        meta: editorGeneratedMaterialMeta("default-scene", { protected: true }),
      });
      manifestChanged ||= before !== manifestSnapshot(assetManifestStore);
    }
  }

  if (manifestChanged) {
    await assetManifestStore.save();
  }

  return getEditorMaterialGraphs(assetManifestStore, true);
}
