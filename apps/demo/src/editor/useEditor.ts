import { useContext, useSyncExternalStore } from "react";
import { EditorContext } from "./EditorContext";
import type { EditorContextValue } from "./EditorContext";

export function useEditor(): EditorContextValue {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error("useEditor must be used within EditorContext");
  return ctx;
}

export function useSelectedEntity(): number | null {
  const { store } = useEditor();
  useSyncExternalStore(store.subscribeSelection, store.getSelectionSnapshot);
  return store.getSelectedEntity();
}

export function useSelectedEntities(): readonly number[] {
  const { store } = useEditor();
  useSyncExternalStore(store.subscribeSelection, store.getSelectionSnapshot);
  return store.getSelectedEntities();
}

export function useEntities(): number {
  const { store } = useEditor();
  return useSyncExternalStore(store.subscribeEntities, store.getEntitySnapshot);
}

export function useProjectFolder() {
  const { projectFolder } = useEditor();
  useSyncExternalStore(projectFolder.subscribe, projectFolder.getSnapshot);
  return projectFolder;
}

export function useSceneName(): string | null {
  const { store } = useEditor();
  useSyncExternalStore(store.subscribeScene, store.getSceneSnapshot);
  return store.getSceneName();
}

export function useSceneDirty(): boolean {
  const { store } = useEditor();
  useSyncExternalStore(store.subscribeScene, store.getSceneSnapshot);
  return store.isSceneDirty();
}

export function useSceneControllerState() {
  const { sceneController } = useEditor();
  useSyncExternalStore(
    sceneController.subscribe,
    sceneController.getSnapshot
  );
  return sceneController.getState();
}

export function useCommandStackState() {
  const { commandStack } = useEditor();
  useSyncExternalStore(commandStack.subscribe, commandStack.getSnapshot);
  return commandStack.getState();
}

export function useProjectLifecycleState() {
  const { projectLifecycle } = useEditor();
  useSyncExternalStore(
    projectLifecycle.subscribe,
    projectLifecycle.getSnapshot
  );
  return projectLifecycle.getState();
}

export function useTransformToolState() {
  const { store } = useEditor();
  useSyncExternalStore(store.subscribeToolState, store.getToolStateSnapshot);
  return store.getToolState();
}

export function useThumbnailCache() {
  const { thumbnailCache } = useEditor();
  useSyncExternalStore(thumbnailCache.subscribe, thumbnailCache.getSnapshot);
  return thumbnailCache;
}

export function useAssetManifestStore() {
  const { assetManifestStore } = useEditor();
  useSyncExternalStore(
    assetManifestStore.subscribe,
    assetManifestStore.getSnapshot
  );
  return assetManifestStore;
}

export function useAssetDiagnostics(entity: number | null) {
  const { assetDiagnostics } = useEditor();
  useSyncExternalStore(
    assetDiagnostics.subscribe,
    assetDiagnostics.getSnapshot
  );
  return entity === null ? [] : assetDiagnostics.getEntityDiagnostics(entity);
}

export function useAllAssetDiagnostics() {
  const { assetDiagnostics } = useEditor();
  useSyncExternalStore(
    assetDiagnostics.subscribe,
    assetDiagnostics.getSnapshot
  );
  return assetDiagnostics.getAllDiagnostics();
}
