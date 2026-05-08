import {
  createContext,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type {
  AssetManifestStore,
  ProjectFolder,
  ThumbnailCache,
} from "@fnayr/editor-assets";

export type EditorReactContextValue = {
  projectFolder: ProjectFolder;
  thumbnailCache: ThumbnailCache;
  assetManifestStore: AssetManifestStore;
  reloadAsset: (type: string, uris: string[]) => void;
  openMaterialAsset: (path: string) => Promise<void>;
};

const EditorReactContext = createContext<EditorReactContextValue | null>(null);

export function EditorReactProvider({
  value,
  children,
}: {
  value: EditorReactContextValue;
  children: ReactNode;
}) {
  return (
    <EditorReactContext.Provider value={value}>
      {children}
    </EditorReactContext.Provider>
  );
}

export function useEditorReact(): EditorReactContextValue {
  const context = useContext(EditorReactContext);
  if (!context) {
    throw new Error("useEditorReact must be used within EditorReactProvider");
  }
  return context;
}

export function useProjectFolder(): ProjectFolder {
  const { projectFolder } = useEditorReact();
  useSyncExternalStore(projectFolder.subscribe, projectFolder.getSnapshot);
  return projectFolder;
}

export function useThumbnailCache(): ThumbnailCache {
  const { thumbnailCache } = useEditorReact();
  useSyncExternalStore(thumbnailCache.subscribe, thumbnailCache.getSnapshot);
  return thumbnailCache;
}

export function useAssetManifestStore(): AssetManifestStore {
  const { assetManifestStore } = useEditorReact();
  useSyncExternalStore(
    assetManifestStore.subscribe,
    assetManifestStore.getSnapshot
  );
  return assetManifestStore;
}

export function useReloadAsset(): (type: string, uris: string[]) => void {
  return useEditorReact().reloadAsset;
}

export function useOpenMaterialAsset(): (path: string) => Promise<void> {
  return useEditorReact().openMaterialAsset;
}
