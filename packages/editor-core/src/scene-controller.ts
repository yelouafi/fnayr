import type {
  ComponentRegistry,
  EcsWorld,
  Hierarchy,
} from "@fnayr/ecs";
import type { EditorStore } from "./store";
import type { EditorCommandStack } from "./commands";
import {
  replaceEditorScene,
  serializeEditorScene,
  type ReplaceEditorSceneResult,
} from "./scene-persistence";
import { isProjectSceneError } from "@fnayr/editor-project";
import type {
  ProjectSceneStore,
  ProjectSceneSummary,
  SavedScenePayload,
} from "@fnayr/editor-project";

export type EditorSceneControllerPhase = "idle" | "loading" | "saving";

export type EditorSceneControllerState = {
  phase: EditorSceneControllerPhase;
  lastError: string | null;
};

export type EditorSceneSummary = ProjectSceneSummary;

export type EditorSceneSaveResult = "saved" | "needs-name";

export type EditorSceneProjectFolder = {
  readonly isOpen: boolean;
};

export type EditorSceneAssetManifestStore = {
  load(): Promise<boolean>;
};

export type EditorSceneControllerOptions<R extends ComponentRegistry> = {
  registry: R;
  world: EcsWorld<R>;
  hierarchy: Hierarchy<R>;
  store: EditorStore<R>;
  projectFolder: EditorSceneProjectFolder;
  assetManifestStore: EditorSceneAssetManifestStore;
  sceneStore: ProjectSceneStore;
  projectReady: Promise<void>;
  commandStack?: EditorCommandStack<R>;
  prepareSceneDataForSave?: (data: unknown) => unknown;
  createNewSceneData?: () => unknown;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class EditorSceneController<R extends ComponentRegistry> {
  private readonly registry: R;
  private readonly world: EcsWorld<R>;
  private readonly hierarchy: Hierarchy<R>;
  private readonly store: EditorStore<R>;
  private readonly projectFolder: EditorSceneProjectFolder;
  private readonly assetManifestStore: EditorSceneAssetManifestStore;
  private readonly sceneStore: ProjectSceneStore;
  private readonly projectReady: Promise<void>;
  private readonly commandStack: EditorCommandStack<R> | undefined;
  private readonly prepareSceneDataForSave:
    | ((data: unknown) => unknown)
    | undefined;
  private readonly createNewSceneData: () => unknown;
  private readonly listeners = new Set<() => void>();
  private phase: EditorSceneControllerPhase = "idle";
  private lastError: string | null = null;
  private version = 0;
  private autoloadStarted = false;

  constructor(options: EditorSceneControllerOptions<R>) {
    this.registry = options.registry;
    this.world = options.world;
    this.hierarchy = options.hierarchy;
    this.store = options.store;
    this.projectFolder = options.projectFolder;
    this.assetManifestStore = options.assetManifestStore;
    this.sceneStore = options.sceneStore;
    this.projectReady = options.projectReady;
    this.commandStack = options.commandStack;
    this.prepareSceneDataForSave = options.prepareSceneDataForSave;
    this.createNewSceneData =
      options.createNewSceneData ?? (() => ({ version: 1, entities: [] }));
  }

  subscribe = (callback: () => void): (() => void) => {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  };

  getSnapshot = (): number => {
    return this.version;
  };

  getState(): EditorSceneControllerState {
    return {
      phase: this.phase,
      lastError: this.lastError,
    };
  }

  serializeScene() {
    return serializeEditorScene(this.registry, this.world, this.hierarchy);
  }

  serializeSceneForSave(): unknown {
    const data = this.serializeScene();
    return this.prepareSceneDataForSave
      ? this.prepareSceneDataForSave(data)
      : data;
  }

  loadSceneData(json: unknown): ReplaceEditorSceneResult {
    this.store.selectEntity(null);
    const result = this.store.runWithoutDirty(() =>
      replaceEditorScene(this.registry, this.world, this.hierarchy, json)
    );
    if (result.issues.length > 0) {
      console.warn("Loaded scene with validation issues:", result.issues);
    }
    this.commandStack?.reset();
    if (!this.commandStack) {
      this.store.markClean();
    }
    return result;
  }

  async autoloadLastScene(): Promise<boolean> {
    if (this.autoloadStarted) {
      return false;
    }
    this.autoloadStarted = true;

    return this.openLastScene();
  }

  async openLastScene(): Promise<boolean> {
    const lastId = this.store.getLastSceneId();
    if (!lastId) {
      return false;
    }

    await this.projectReady;
    if (!this.projectFolder.isOpen) {
      return false;
    }

    try {
      await this.openScene(lastId);
      return true;
    } catch (error) {
      if (isProjectSceneError(error, "not-found")) {
        this.store.clearLastSceneId();
        this.setState({ phase: "idle", lastError: null });
        return false;
      }
      throw error;
    }
  }

  async listScenes(): Promise<EditorSceneSummary[]> {
    return this.run("loading", () => this.sceneStore.listScenes());
  }

  async openScene(id: string): Promise<SavedScenePayload> {
    return this.run("loading", async () => {
      await this.prepareProjectAssets();

      const json = await this.sceneStore.loadScene(id);
      this.loadSceneData(json.data);
      this.store.setScene(json.id, json.name);
      return json;
    });
  }

  async newScene(): Promise<void> {
    return this.run("loading", async () => {
      this.loadSceneData(this.createNewSceneData());
      this.store.setScene(null, null);
    });
  }

  async saveScene(): Promise<EditorSceneSaveResult> {
    const sceneId = this.store.getSceneId();
    if (!sceneId) {
      return "needs-name";
    }

    return this.run<EditorSceneSaveResult>("saving", async () => {
      const name = this.store.getSceneName() ?? "Scene";
      const data = this.serializeSceneForSave();
      await this.sceneStore.updateScene(sceneId, name, data);
      if (this.commandStack) {
        this.commandStack.markClean();
      } else {
        this.store.markClean();
      }
      return "saved";
    });
  }

  async renameScene(id: string, name: string): Promise<SavedScenePayload | null> {
    const sceneName = name.trim();
    if (!id || !sceneName) {
      return null;
    }

    return this.run("saving", async () => {
      const existing = await this.sceneStore.loadScene(id);
      const updated = await this.sceneStore.updateScene(
        id,
        sceneName,
        existing.data
      );
      if (this.store.getSceneId() === id) {
        this.store.setSceneName(updated.name);
      }
      return updated;
    });
  }

  async duplicateScene(
    id: string,
    name: string
  ): Promise<SavedScenePayload | null> {
    const sceneName = name.trim();
    if (!id || !sceneName) {
      return null;
    }

    return this.run("saving", async () => {
      const existing = await this.sceneStore.loadScene(id);
      return this.sceneStore.createScene(sceneName, existing.data);
    });
  }

  async deleteScene(id: string): Promise<void> {
    if (!id) {
      return;
    }

    return this.run("saving", async () => {
      await this.sceneStore.deleteScene(id);
      if (this.store.getSceneId() === id) {
        this.loadSceneData(this.createNewSceneData());
        this.store.setScene(null, null);
      }
    });
  }

  async saveSceneAs(name: string): Promise<SavedScenePayload | null> {
    const sceneName = name.trim();
    if (!sceneName) {
      return null;
    }

    return this.run("saving", async () => {
      const data = this.serializeSceneForSave();
      const json = await this.sceneStore.createScene(sceneName, data);
      this.store.setScene(json.id, json.name);
      this.commandStack?.markClean();
      return json;
    });
  }

  dispose(): void {
    this.listeners.clear();
  }

  private async prepareProjectAssets(): Promise<void> {
    await this.projectReady;
    if (this.projectFolder.isOpen) {
      await this.assetManifestStore.load();
    }
  }

  private async run<T>(
    phase: EditorSceneControllerPhase,
    fn: () => Promise<T>
  ): Promise<T> {
    this.setState({ phase, lastError: null });
    try {
      const result = await fn();
      this.setState({ phase: "idle" });
      return result;
    } catch (error) {
      this.setState({ phase: "idle", lastError: errorMessage(error) });
      throw error;
    }
  }

  private setState(next: Partial<EditorSceneControllerState>): void {
    const phase = next.phase ?? this.phase;
    const lastError =
      "lastError" in next ? next.lastError ?? null : this.lastError;

    if (phase === this.phase && lastError === this.lastError) {
      return;
    }

    this.phase = phase;
    this.lastError = lastError;
    this.version++;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
