import { createContext } from "react";
import type {
  EditorSceneController,
  EditorStore,
} from "@fnayr/editor-core";
import type { RenderRuntime as ThreeBinding } from "@fnayr/three-engine";
import type { Hierarchy } from "@fnayr/ecs";
import type { EcsWorld } from "@fnayr/ecs";
import type { editorRegistry } from "./editorRegistry";
import type { GizmoManager } from "@fnayr/editor-three";
import type { EditorCameraControls } from "@fnayr/editor-three";
import type { ProjectFolder } from "@fnayr/editor-assets";
import type { ThumbnailCache } from "@fnayr/editor-assets";
import type { AssetManifestStore } from "@fnayr/editor-assets";
import type { AssetDiagnosticsStore } from "@fnayr/editor-assets";
import type { EditorCommandStack } from "@fnayr/editor-core";
import type { ProjectLifecycleController } from "./projectLifecycle";

type Registry = typeof editorRegistry;

export type EditorContextValue = {
  store: EditorStore<Registry>;
  world: EcsWorld<Registry>;
  hierarchy: Hierarchy<Registry>;
  binding: ThreeBinding<Registry>;
  gizmo: GizmoManager<Registry>;
  controls: EditorCameraControls;
  projectFolder: ProjectFolder;
  thumbnailCache: ThumbnailCache;
  assetManifestStore: AssetManifestStore;
  projectReady: Promise<void>;
  sceneController: EditorSceneController<Registry>;
  assetDiagnostics: AssetDiagnosticsStore;
  commandStack: EditorCommandStack<Registry>;
  reloadAsset: (type: string, uris: string[]) => void;
  projectLifecycle: ProjectLifecycleController;
};

export const EditorContext = createContext<EditorContextValue | null>(null);
