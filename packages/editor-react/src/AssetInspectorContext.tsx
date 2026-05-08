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
  useProjectFolder,
  useReloadAsset,
} from "./EditorReactContext";
import type { AssetType } from "@fnayr/editor-assets";
import type { GltfSubAssetKind } from "@fnayr/editor-assets";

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

export type AssetInspectorContextValue = {
  selectedAsset: SelectedAsset | null;
  materialDraft: MaterialAsset | null;
  materialIssues: string[];
  materialDirty: boolean;
  materialSaving: boolean;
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
  updateMaterialDraft: (value: MaterialAsset) => void;
  saveMaterialAsset: () => Promise<void>;
  closeAssetInspector: () => void;
  closeAssetInspectorForPath: (path: string) => void;
};

const AssetInspectorContext =
  createContext<AssetInspectorContextValue | null>(null);

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

export function AssetInspectorProvider({ children }: { children: ReactNode }) {
  const reloadAsset = useReloadAsset();
  const projectFolder = useProjectFolder();
  const assetManifestStore = useAssetManifestStore();
  const [selectedAsset, setSelectedAsset] = useState<SelectedAsset | null>(null);
  const [materialDraft, setMaterialDraft] = useState<MaterialAsset | null>(null);
  const [materialIssues, setMaterialIssues] = useState<string[]>([]);
  const [materialDirty, setMaterialDirty] = useState(false);
  const [materialSaving, setMaterialSaving] = useState(false);
  const materialLoadTokenRef = useRef(0);

  const closeAssetInspector = useCallback(() => {
    materialLoadTokenRef.current++;
    setSelectedAsset(null);
    setMaterialDraft(null);
    setMaterialIssues([]);
    setMaterialDirty(false);
    setMaterialSaving(false);
  }, []);

  const inspectFolderAsset = useCallback(
    (asset: {
      path: string;
      name: string;
      fileCount: number;
      itemCount: number;
    }) => {
      materialLoadTokenRef.current++;
      setSelectedAsset({ kind: "folder", ...asset });
      setMaterialDraft(null);
      setMaterialIssues([]);
      setMaterialDirty(false);
      setMaterialSaving(false);
    },
    []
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
      setSelectedAsset({ kind: "subasset", ...asset });
      setMaterialDraft(null);
      setMaterialIssues([]);
      setMaterialDirty(false);
      setMaterialSaving(false);
    },
    []
  );

  const inspectFileAsset = useCallback(
    async (path: string, assetType: AssetType | null) => {
      const token = ++materialLoadTokenRef.current;
      const catalogEntry = assetManifestStore.getEntryByUri(path);
      setSelectedAsset({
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
      setMaterialDraft(null);
      setMaterialIssues([]);
      setMaterialDirty(false);
      setMaterialSaving(false);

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
    [assetManifestStore, projectFolder]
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
      setSelectedAsset((current) =>
        current?.kind === "file" && current.path === selectedAsset.path
          ? {
              ...current,
              assetType: "material",
              stableUri: assetManifestStore.stableUriForEntry(entry),
              catalogId: entry.id,
              catalogLabel: entry.label,
            }
          : current
      );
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
  ]);

  const closeAssetInspectorForPath = useCallback(
    (path: string) => {
      if (
        selectedAsset?.path === path ||
        (selectedAsset?.kind === "subasset" && selectedAsset.parentPath === path)
      ) {
        closeAssetInspector();
      }
    },
    [closeAssetInspector, selectedAsset]
  );

  useEffect(() => {
    if (!projectFolder.isOpen) {
      closeAssetInspector();
    }
  }, [closeAssetInspector, projectFolder.isOpen]);

  const value = useMemo<AssetInspectorContextValue>(
    () => ({
      selectedAsset,
      materialDraft,
      materialIssues,
      materialDirty,
      materialSaving,
      inspectFileAsset,
      inspectFolderAsset,
      inspectSubAsset,
      openMaterialAsset,
      updateMaterialDraft,
      saveMaterialAsset,
      closeAssetInspector,
      closeAssetInspectorForPath,
    }),
    [
      closeAssetInspector,
      closeAssetInspectorForPath,
      materialDirty,
      materialDraft,
      materialIssues,
      materialSaving,
      inspectFileAsset,
      inspectFolderAsset,
      inspectSubAsset,
      openMaterialAsset,
      saveMaterialAsset,
      selectedAsset,
      updateMaterialDraft,
    ]
  );

  return (
    <AssetInspectorContext.Provider value={value}>
      {children}
    </AssetInspectorContext.Provider>
  );
}

export function useAssetInspector(): AssetInspectorContextValue {
  const ctx = useContext(AssetInspectorContext);
  if (!ctx) {
    throw new Error(
      "useAssetInspector must be used within AssetInspectorProvider"
    );
  }
  return ctx;
}
