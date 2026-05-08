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

export type EditorSceneControllerPhase = "idle" | "loading" | "saving";

export type EditorSceneControllerState = {
  phase: EditorSceneControllerPhase;
  lastError: string | null;
};

export type EditorSceneSummary = {
  id: string;
  name: string;
};

export type EditorSceneSaveResult = "saved" | "needs-name";

type FetchLike = typeof fetch;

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
  projectReady: Promise<void>;
  commandStack?: EditorCommandStack<R>;
  fetchImpl?: FetchLike;
};

type SavedScenePayload = {
  id: string;
  name: string;
  data: unknown;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isScenePayload(value: unknown): value is SavedScenePayload {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.name === "string" &&
    "data" in record
  );
}

function isSceneSummary(value: unknown): value is EditorSceneSummary {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return typeof record.id === "string" && typeof record.name === "string";
}

async function readJson(res: Response, label: string): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    throw new Error(`${label} returned invalid JSON`);
  }
}

export class EditorSceneController<R extends ComponentRegistry> {
  private readonly registry: R;
  private readonly world: EcsWorld<R>;
  private readonly hierarchy: Hierarchy<R>;
  private readonly store: EditorStore<R>;
  private readonly projectFolder: EditorSceneProjectFolder;
  private readonly assetManifestStore: EditorSceneAssetManifestStore;
  private readonly projectReady: Promise<void>;
  private readonly commandStack: EditorCommandStack<R> | undefined;
  private readonly fetchImpl: FetchLike;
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
    this.projectReady = options.projectReady;
    this.commandStack = options.commandStack;
    this.fetchImpl = options.fetchImpl ?? fetch.bind(globalThis);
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

    const lastId = this.store.getLastSceneId();
    if (!lastId) {
      return false;
    }

    await this.openScene(lastId);
    return true;
  }

  async listScenes(): Promise<EditorSceneSummary[]> {
    return this.run("loading", async () => {
      const res = await this.fetchImpl("/api/scenes");
      if (!res.ok) {
        throw new Error("Failed to fetch scene list");
      }

      const json = await readJson(res, "Scene list");
      if (!Array.isArray(json)) {
        throw new Error("Scene list returned an invalid payload");
      }
      return json.filter(isSceneSummary);
    });
  }

  async openScene(id: string): Promise<SavedScenePayload> {
    return this.run("loading", async () => {
      await this.prepareProjectAssets();

      const res = await this.fetchImpl(`/api/scenes/${id}`);
      if (!res.ok) {
        throw new Error("Failed to load scene");
      }

      const json = await readJson(res, "Scene");
      if (!isScenePayload(json)) {
        throw new Error("Scene returned an invalid payload");
      }

      this.loadSceneData(json.data);
      this.store.setScene(json.id, json.name);
      return json;
    });
  }

  async saveScene(): Promise<EditorSceneSaveResult> {
    const sceneId = this.store.getSceneId();
    if (!sceneId) {
      return "needs-name";
    }

    return this.run<EditorSceneSaveResult>("saving", async () => {
      const name = this.store.getSceneName() ?? "Scene";
      const data = this.serializeScene();
      const res = await this.fetchImpl(`/api/scenes/${sceneId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, data }),
      });
      if (!res.ok) {
        throw new Error("Failed to update scene");
      }
      if (this.commandStack) {
        this.commandStack.markClean();
      } else {
        this.store.markClean();
      }
      return "saved";
    });
  }

  async saveSceneAs(name: string): Promise<SavedScenePayload | null> {
    const sceneName = name.trim();
    if (!sceneName) {
      return null;
    }

    return this.run("saving", async () => {
      const data = this.serializeScene();
      const res = await this.fetchImpl("/api/scenes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: sceneName, data }),
      });
      if (!res.ok) {
        throw new Error("Failed to create scene");
      }

      const json = await readJson(res, "Created scene");
      if (!isScenePayload(json)) {
        throw new Error("Created scene returned an invalid payload");
      }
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
