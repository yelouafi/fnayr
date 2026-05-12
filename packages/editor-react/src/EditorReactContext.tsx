import {
  createContext,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { EcsWorld, Hierarchy } from "@fnayr/ecs";
import type {
  EditorCommandStack,
  EditorAssetInspectionTarget,
  EditorAssetBrowserStateValue,
  EditorDragIntentValue,
  EditorInspectionTargetValue,
  EditorInspectorPanelStateValue,
  EditorInspectorFocusTarget,
  EditorToolStateValue,
  EditorStore,
} from "@fnayr/editor-core";
import type {
  AssetDiagnosticsStore,
  AssetManifestStore,
  ProjectFolder,
  ThumbnailCache,
} from "@fnayr/editor-assets";

export type EditorCreationTransform = {
  position?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
};

export type EditorReactContextValue = {
  world: EcsWorld<any>;
  hierarchy: Hierarchy<any>;
  store: EditorStore<any>;
  commandStack: EditorCommandStack<any>;
  projectFolder: ProjectFolder;
  thumbnailCache: ThumbnailCache;
  assetManifestStore: AssetManifestStore;
  assetDiagnostics: AssetDiagnosticsStore;
  reloadAsset: (type: string, uris: string[]) => void;
  openProjectFolder?: () => Promise<boolean>;
  reconnectProjectFolder?: () => Promise<boolean>;
  getCreationTransform?: () => EditorCreationTransform | undefined;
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

export function useProjectFolderActions(): {
  openProjectFolder: () => Promise<boolean>;
  reconnectProjectFolder: () => Promise<boolean>;
} {
  const { projectFolder, openProjectFolder, reconnectProjectFolder } =
    useEditorReact();
  return {
    openProjectFolder:
      openProjectFolder ?? (() => projectFolder.open()),
    reconnectProjectFolder:
      reconnectProjectFolder ?? (() => projectFolder.restore()),
  };
}

export function useEditorWorld(): EcsWorld<any> {
  return useEditorReact().world;
}

export function useEditorHierarchy(): Hierarchy<any> {
  return useEditorReact().hierarchy;
}

export function useEditorStore(): EditorStore<any> {
  return useEditorReact().store;
}

export function useEditorCommandStack(): EditorCommandStack<any> {
  return useEditorReact().commandStack;
}

export function useEntities(): number {
  const { store } = useEditorReact();
  return useSyncExternalStore(store.subscribeEntities, store.getEntitySnapshot);
}

export function useSelectedEntity(): number | null {
  const { store } = useEditorReact();
  useSyncExternalStore(store.subscribeSelection, store.getSelectionSnapshot);
  return store.getSelectedEntity();
}

export function useSelectedEntities(): readonly number[] {
  const { store } = useEditorReact();
  useSyncExternalStore(store.subscribeSelection, store.getSelectionSnapshot);
  return store.getSelectedEntities();
}

export function useHoveredEntity(): number | null {
  const { store } = useEditorReact();
  useSyncExternalStore(store.subscribeHover, store.getHoverSnapshot);
  return store.getHoveredEntity();
}

export function useInspectorFocusedComponent(): EditorInspectorFocusTarget | null {
  const { store } = useEditorReact();
  useSyncExternalStore(
    store.subscribeInspectorFocus,
    store.getInspectorFocusSnapshot
  );
  return store.getInspectorFocusedComponent();
}

export function useEditorInspectorPanelState(): EditorInspectorPanelStateValue {
  const { store } = useEditorReact();
  useSyncExternalStore(
    store.subscribeInspectorPanels,
    store.getInspectorPanelSnapshot
  );
  return store.getInspectorPanelState();
}

export function useEditorInspectionTarget(): EditorInspectionTargetValue | null {
  const { store } = useEditorReact();
  useSyncExternalStore(
    store.subscribeInspectionTarget,
    store.getInspectionTargetSnapshot
  );
  return store.getInspectionTarget();
}

export function useInspectedAsset(): EditorAssetInspectionTarget | null {
  const { store } = useEditorReact();
  useSyncExternalStore(
    store.subscribeInspectionTarget,
    store.getInspectionTargetSnapshot
  );
  return store.getInspectedAsset();
}

export function useEditorDragIntent(): EditorDragIntentValue | null {
  const { store } = useEditorReact();
  useSyncExternalStore(store.subscribeDragIntent, store.getDragIntentSnapshot);
  return store.getDragIntent();
}

export function useEditorToolState(): EditorToolStateValue {
  const { store } = useEditorReact();
  useSyncExternalStore(store.subscribeToolState, store.getToolStateSnapshot);
  return store.getToolState();
}

export function useEditorAssetBrowserState(): EditorAssetBrowserStateValue {
  const { store } = useEditorReact();
  useSyncExternalStore(
    store.subscribeAssetBrowser,
    store.getAssetBrowserSnapshot
  );
  return store.getAssetBrowserState();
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

export function useEditorCreationTransform():
  | (() => EditorCreationTransform | undefined)
  | undefined {
  return useEditorReact().getCreationTransform;
}

export function useAssetDiagnosticsStore(): AssetDiagnosticsStore {
  const { assetDiagnostics } = useEditorReact();
  useSyncExternalStore(
    assetDiagnostics.subscribe,
    assetDiagnostics.getSnapshot
  );
  return assetDiagnostics;
}

export function useAssetDiagnostics(entity: number | null) {
  const assetDiagnostics = useAssetDiagnosticsStore();
  return entity === null ? [] : assetDiagnostics.getEntityDiagnostics(entity);
}

export function useAllAssetDiagnostics() {
  const assetDiagnostics = useAssetDiagnosticsStore();
  return assetDiagnostics.getAllDiagnostics();
}
