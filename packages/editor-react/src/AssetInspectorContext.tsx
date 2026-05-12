import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  createDefaultMaterialAsset,
  materializeMaterialAsset,
  stringifyMaterialAsset,
  type MaterialAsset,
} from "@fnayr/three-engine";
import {
  useAssetManifestStore,
  useEditorStore,
  useInspectedAsset,
  useProjectFolder,
  useReloadAsset,
} from "./EditorReactContext";
import type { AssetType } from "@fnayr/editor-assets";
import type { GltfSubAssetKind } from "@fnayr/editor-assets";
import type { EditorAssetInspectionTarget } from "@fnayr/editor-core";

export type SelectedAsset =
  | {
      kind: "file";
      path: string;
      name: string;
      assetType: AssetType | null;
      stableUri: string;
      catalogId?: string;
      catalogLabel?: string;
    }
  | {
      kind: "folder";
      path: string;
      name: string;
      fileCount: number;
      itemCount: number;
    }
  | {
      kind: "subasset";
      path: string;
      name: string;
      parentPath: string;
      parentName: string;
      stableUri: string;
      subId: string;
      subKind: GltfSubAssetKind;
      detail: string;
    };

export type AssetInspectionActionsContextValue = {
  inspectFileAsset: (path: string, assetType: AssetType | null) => Promise<void>;
  inspectFolderAsset: (asset: {
    path: string;
    name: string;
    fileCount: number;
    itemCount: number;
  }) => void;
  inspectSubAsset: (asset: {
    path: string;
    name: string;
    parentPath: string;
    parentName: string;
    stableUri: string;
    subId: string;
    subKind: GltfSubAssetKind;
    detail: string;
  }) => void;
  openMaterialAsset: (path: string) => Promise<void>;
  closeAssetInspector: () => void;
  closeAssetInspectorForPath: (path: string) => void;
};

export type MaterialAssetFormContextValue = {
  materialDraft: MaterialAsset | null;
  materialIssues: string[];
  materialDirty: boolean;
  materialSaving: boolean;
  updateMaterialDraft: (value: MaterialAsset) => void;
  saveMaterialAsset: () => Promise<void>;
};

export type AssetInspectorContextValue =
  AssetInspectionActionsContextValue & MaterialAssetFormContextValue;

const AssetInspectionActionsContext =
  createContext<AssetInspectionActionsContextValue | null>(null);

const MaterialAssetFormContext =
  createContext<MaterialAssetFormContextValue | null>(null);

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

const ASSET_TYPES: readonly AssetType[] = [
  "mesh",
  "texture",
  "glb",
  "material",
  "videoClip",
  "audioClip",
];

const GLTF_SUB_ASSET_KINDS: readonly GltfSubAssetKind[] = [
  "scene",
  "node",
  "mesh",
  "material",
  "animation",
  "camera",
  "skin",
  "texture",
  "image",
];

function toAssetType(value: string | null): AssetType | null {
  return value !== null && ASSET_TYPES.includes(value as AssetType)
    ? (value as AssetType)
    : null;
}

function toGltfSubAssetKind(value: string): GltfSubAssetKind | null {
  return GLTF_SUB_ASSET_KINDS.includes(value as GltfSubAssetKind)
    ? (value as GltfSubAssetKind)
    : null;
}

function selectedAssetFromInspectionTarget(
  target: EditorAssetInspectionTarget | null
): SelectedAsset | null {
  if (target?.kind === "file") {
    return {
      ...target,
      assetType: toAssetType(target.assetType),
    };
  }
  if (target?.kind === "folder") {
    return target;
  }
  if (target?.kind === "subasset") {
    const subKind = toGltfSubAssetKind(target.subKind);
    return subKind === null ? null : { ...target, subKind };
  }
  return null;
}

export function useSelectedAsset(): SelectedAsset | null {
  const inspectedAsset = useInspectedAsset();
  return useMemo(
    () => selectedAssetFromInspectionTarget(inspectedAsset),
    [inspectedAsset]
  );
}

export function AssetInspectorProvider({ children }: { children: ReactNode }) {
  const store = useEditorStore();
  const reloadAsset = useReloadAsset();
  const projectFolder = useProjectFolder();
  const assetManifestStore = useAssetManifestStore();
  const selectedAsset = useSelectedAsset();
  const [materialDraft, setMaterialDraft] = useState<MaterialAsset | null>(null);
  const [materialIssues, setMaterialIssues] = useState<string[]>([]);
  const [materialDirty, setMaterialDirty] = useState(false);
  const [materialSaving, setMaterialSaving] = useState(false);
  const materialLoadTokenRef = useRef(0);

  const resetMaterialState = useCallback(() => {
    setMaterialDraft(null);
    setMaterialIssues([]);
    setMaterialDirty(false);
    setMaterialSaving(false);
  }, []);

  const closeAssetInspector = useCallback(() => {
    materialLoadTokenRef.current++;
    store.clearAssetInspection();
    resetMaterialState();
  }, [resetMaterialState, store]);

  useEffect(() => {
    if (
      selectedAsset?.kind === "file" &&
      selectedAsset.assetType === "material"
    ) {
      return;
    }
    materialLoadTokenRef.current++;
    resetMaterialState();
  }, [resetMaterialState, selectedAsset]);

  const inspectFolderAsset = useCallback(
    (asset: {
      path: string;
      name: string;
      fileCount: number;
      itemCount: number;
    }) => {
      materialLoadTokenRef.current++;
      store.inspectAsset({ kind: "folder", ...asset });
      resetMaterialState();
    },
    [resetMaterialState, store]
  );

  const inspectSubAsset = useCallback(
    (asset: {
      path: string;
      name: string;
      parentPath: string;
      parentName: string;
      stableUri: string;
      subId: string;
      subKind: GltfSubAssetKind;
      detail: string;
    }) => {
      materialLoadTokenRef.current++;
      store.inspectAsset({ kind: "subasset", ...asset });
      resetMaterialState();
    },
    [resetMaterialState, store]
  );

  const inspectFileAsset = useCallback(
    async (path: string, assetType: AssetType | null) => {
      const token = ++materialLoadTokenRef.current;
      const catalogEntry = assetManifestStore.getEntryByUri(path);
      store.inspectAsset({
        kind: "file",
        path,
        name: fileName(path),
        assetType,
        stableUri: catalogEntry
          ? assetManifestStore.stableUriForEntry(catalogEntry)
          : path,
        catalogId: catalogEntry?.id,
        catalogLabel: catalogEntry?.label,
      });
      resetMaterialState();

      if (assetType !== "material") {
        return;
      }

      try {
        const file = await projectFolder.getFile(path);
        const raw = JSON.parse(await file.text());
        const result = materializeMaterialAsset(raw);
        if (token !== materialLoadTokenRef.current) {
          return;
        }
        setMaterialDraft(result.value);
        setMaterialIssues(
          result.issues.map((issue) => `${issue.path}: ${issue.message}`)
        );
      } catch (error) {
        if (token !== materialLoadTokenRef.current) {
          return;
        }
        setMaterialDraft(createDefaultMaterialAsset());
        setMaterialIssues([
          error instanceof Error ? error.message : "Failed to load material",
        ]);
      }
    },
    [assetManifestStore, projectFolder, resetMaterialState, store]
  );

  const openMaterialAsset = useCallback(
    async (path: string) => {
      await inspectFileAsset(path, "material");
    },
    [inspectFileAsset]
  );

  const updateMaterialDraft = useCallback((value: MaterialAsset) => {
    setMaterialDraft(value);
    setMaterialDirty(true);
  }, []);

  const saveMaterialAsset = useCallback(async () => {
    if (
      selectedAsset?.kind !== "file" ||
      selectedAsset.assetType !== "material" ||
      !materialDraft
    ) {
      return;
    }

    const result = materializeMaterialAsset(materialDraft);
    setMaterialIssues(
      result.issues.map((issue) => `${issue.path}: ${issue.message}`)
    );
    if (result.issues.length > 0) {
      return;
    }

    setMaterialSaving(true);
    try {
      await projectFolder.writeTextFile(
        selectedAsset.path,
        stringifyMaterialAsset(result.value),
        "application/json"
      );
      const entry = assetManifestStore.upsertImportedAsset({
        uri: selectedAsset.path,
        type: "material",
      });
      await assetManifestStore.save();
      reloadAsset("material", [
        selectedAsset.path,
        assetManifestStore.stableUriForEntry(entry),
      ]);
      const current = store.getInspectedAsset();
      if (current?.kind === "file" && current.path === selectedAsset.path) {
        store.inspectAsset({
          ...current,
          assetType: "material",
          stableUri: assetManifestStore.stableUriForEntry(entry),
          catalogId: entry.id,
          catalogLabel: entry.label,
        });
      }
      setMaterialDraft(result.value);
      setMaterialDirty(false);
    } catch (err) {
      console.warn("Failed to save material asset:", err);
    } finally {
      setMaterialSaving(false);
    }
  }, [
    assetManifestStore,
    materialDraft,
    projectFolder,
    reloadAsset,
    selectedAsset,
    store,
  ]);

  const closeAssetInspectorForPath = useCallback(
    (path: string) => {
      const inspectedAsset = store.getInspectedAsset();
      if (
        inspectedAsset?.path === path ||
        (inspectedAsset?.kind === "subasset" &&
          inspectedAsset.parentPath === path)
      ) {
        closeAssetInspector();
      }
    },
    [closeAssetInspector, store]
  );

  useEffect(() => {
    if (!projectFolder.isOpen) {
      closeAssetInspector();
    }
  }, [closeAssetInspector, projectFolder.isOpen]);

  const actionsValue = useMemo<AssetInspectionActionsContextValue>(
    () => ({
      inspectFileAsset,
      inspectFolderAsset,
      inspectSubAsset,
      openMaterialAsset,
      closeAssetInspector,
      closeAssetInspectorForPath,
    }),
    [
      closeAssetInspector,
      closeAssetInspectorForPath,
      inspectFileAsset,
      inspectFolderAsset,
      inspectSubAsset,
      openMaterialAsset,
    ]
  );

  const materialFormValue = useMemo<MaterialAssetFormContextValue>(
    () => ({
      materialDraft,
      materialIssues,
      materialDirty,
      materialSaving,
      updateMaterialDraft,
      saveMaterialAsset,
    }),
    [
      materialDirty,
      materialDraft,
      materialIssues,
      materialSaving,
      saveMaterialAsset,
      updateMaterialDraft,
    ]
  );

  return (
    <AssetInspectionActionsContext.Provider value={actionsValue}>
      <MaterialAssetFormContext.Provider value={materialFormValue}>
        {children}
      </MaterialAssetFormContext.Provider>
    </AssetInspectionActionsContext.Provider>
  );
}

export function useAssetInspectionActions(): AssetInspectionActionsContextValue {
  const ctx = useContext(AssetInspectionActionsContext);
  if (!ctx) {
    throw new Error(
      "useAssetInspectionActions must be used within AssetInspectorProvider"
    );
  }
  return ctx;
}

export function useMaterialAssetForm(): MaterialAssetFormContextValue {
  const ctx = useContext(MaterialAssetFormContext);
  if (!ctx) {
    throw new Error(
      "useMaterialAssetForm must be used within AssetInspectorProvider"
    );
  }
  return ctx;
}

/**
 * @deprecated Prefer useAssetInspectionActions, useMaterialAssetForm, and
 * useSelectedAsset so consumers subscribe only to the editor state they need.
 */
export function useAssetInspector(): AssetInspectorContextValue {
  return {
    ...useAssetInspectionActions(),
    ...useMaterialAssetForm(),
  };
}
