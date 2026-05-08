import {
  createContext,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { EcsWorld } from "@fnayr/ecs";
import type { EditorStore } from "@fnayr/editor-core";
import type {
  AssetDiagnosticsStore,
  AssetManifestStore,
  ProjectFolder,
  ThumbnailCache,
} from "@fnayr/editor-assets";

export type EditorReactContextValue = {
  world: EcsWorld<any>;
  store: EditorStore<any>;
  projectFolder: ProjectFolder;
  thumbnailCache: ThumbnailCache;
  assetManifestStore: AssetManifestStore;
  assetDiagnostics: AssetDiagnosticsStore;
  reloadAsset: (type: string, uris: string[]) => void;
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

export function useEditorWorld(): EcsWorld<any> {
  return useEditorReact().world;
}

export function useEditorStore(): EditorStore<any> {
  return useEditorReact().store;
}

export function useEntities(): number {
  const { store } = useEditorReact();
  return useSyncExternalStore(store.subscribeEntities, store.getEntitySnapshot);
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

export function useAllAssetDiagnostics() {
  const { assetDiagnostics } = useEditorReact();
  useSyncExternalStore(
    assetDiagnostics.subscribe,
    assetDiagnostics.getSnapshot
  );
  return assetDiagnostics.getAllDiagnostics();
}
