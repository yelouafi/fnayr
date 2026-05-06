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
  useEditor,
  useProjectFolder,
} from "./useEditor";

type SelectedAsset = {
  kind: "material";
  path: string;
};

type AssetInspectorContextValue = {
  selectedAsset: SelectedAsset | null;
  materialDraft: MaterialAsset | null;
  materialIssues: string[];
  materialDirty: boolean;
  materialSaving: boolean;
  openMaterialAsset: (path: string) => Promise<void>;
  updateMaterialDraft: (value: MaterialAsset) => void;
  saveMaterialAsset: () => Promise<void>;
  closeAssetInspector: () => void;
  closeAssetInspectorForPath: (path: string) => void;
};

const AssetInspectorContext =
  createContext<AssetInspectorContextValue | null>(null);

export function AssetInspectorProvider({ children }: { children: ReactNode }) {
  const { reloadAsset } = useEditor();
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

  const openMaterialAsset = useCallback(
    async (path: string) => {
      const token = ++materialLoadTokenRef.current;
      setSelectedAsset({ kind: "material", path });
      setMaterialDraft(null);
      setMaterialIssues([]);
      setMaterialDirty(false);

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
    [projectFolder]
  );

  const updateMaterialDraft = useCallback((value: MaterialAsset) => {
    setMaterialDraft(value);
    setMaterialDirty(true);
  }, []);

  const saveMaterialAsset = useCallback(async () => {
    if (selectedAsset?.kind !== "material" || !materialDraft) {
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
      if (selectedAsset?.path === path) {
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
