import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWorld, type EcsWorld } from "@fnayr/ecs";
import { Hierarchy } from "@fnayr/ecs";
import { EditorStore } from "./store";
import {
  EditorSceneController,
  type EditorSceneAssetManifestStore,
  type EditorSceneProjectFolder,
} from "./scene-controller";
import { ProjectSceneError } from "@fnayr/editor-project";
import type { ProjectSceneStore } from "@fnayr/editor-project";
import { testRegistry } from "./test-registry.test-utils";

type Registry = typeof testRegistry;

function stubLocalStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  vi.stubGlobal("localStorage", {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      values.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      values.delete(key);
    }),
  });
}

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function findEntityByName(
  world: EcsWorld<Registry>,
  name: string
): number | undefined {
  for (const entity of world.entities()) {
    if (world.getComponent(entity, "Meta")?.name === name) {
      return entity;
    }
  }
  return undefined;
}

function createSceneStore(
  overrides: Partial<ProjectSceneStore> = {}
): ProjectSceneStore {
  return {
    listScenes: vi.fn(async () => []),
    loadScene: vi.fn(async (id: string) => ({
      id,
      name: "Loaded Scene",
      data: { version: 1, entities: [] },
    })),
    createScene: vi.fn(async (name: string, data: unknown) => ({
      id: "scene-new",
      name,
      data,
    })),
    updateScene: vi.fn(async (id: string, name: string, data: unknown) => ({
      id,
      name,
      data,
    })),
    deleteScene: vi.fn(async () => undefined),
    ...overrides,
  };
}

function createHarness(options: {
  projectReady?: Promise<void>;
  projectOpen?: boolean;
  sceneStore?: ProjectSceneStore;
  loadManifest?: () => Promise<boolean>;
  prepareSceneDataForSave?: (data: unknown) => unknown;
  createNewSceneData?: () => unknown;
}) {
  const world = createWorld(testRegistry);
  const hierarchy = new Hierarchy(world);
  const store = new EditorStore(world);
  const sceneStore = options.sceneStore ?? createSceneStore();
  const projectFolder = {
    get isOpen() {
      return options.projectOpen ?? true;
    },
  } as EditorSceneProjectFolder;
  const assetManifestStore = {
    load: vi.fn(options.loadManifest ?? (async () => true)),
  } as unknown as EditorSceneAssetManifestStore;
  const controller = new EditorSceneController({
    registry: testRegistry,
    world,
    hierarchy,
    store,
    projectFolder,
    assetManifestStore,
    sceneStore,
    projectReady: options.projectReady ?? Promise.resolve(),
    prepareSceneDataForSave: options.prepareSceneDataForSave,
    createNewSceneData: options.createNewSceneData,
  });

  return { world, hierarchy, store, assetManifestStore, sceneStore, controller };
}

describe("EditorSceneController", () => {
  beforeEach(() => {
    stubLocalStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("waits for project readiness and manifest load before opening a scene", async () => {
    const ready = deferred();
    const calls: string[] = [];
    const sceneStore = createSceneStore({
      loadScene: vi.fn(async (id: string) => {
        calls.push(`load:${id}`);
        return {
          id: "scene-1",
          name: "Loaded Scene",
          data: {
            version: 1,
            entities: [
              {
                id: 1,
                components: {
                  Meta: { name: "Loaded Model" },
                  Transform3D: {
                    position: [1, 2, 3],
                    rotation: [0, 0, 0, 1],
                    scale: [1, 1, 1],
                  },
                  ModelRenderer: {
                    asset: {
                      kind: "asset",
                      type: "glb",
                      uri: "asset:models-robot",
                      sub: "",
                      options: {},
                    },
                  },
                },
              },
            ],
          },
        };
      }),
    });
    const { world, store, assetManifestStore, controller } = createHarness({
      projectReady: ready.promise,
      sceneStore,
      loadManifest: async () => {
        calls.push("manifest");
        return true;
      },
    });
    const stale = world.createEntity();
    world.setComponent(stale, "Meta", { name: "Stale" });
    store.selectEntity(stale);
    store.markClean();

    const opened = controller.openScene("scene-1");
    await Promise.resolve();
    expect(calls).toEqual([]);

    ready.resolve();
    await opened;

    expect(assetManifestStore.load).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["manifest", "load:scene-1"]);
    expect(findEntityByName(world, "Stale")).toBeUndefined();
    expect(findEntityByName(world, "Loaded Model")).toBeDefined();
    expect(store.getSelectedEntity()).toBeNull();
    expect(store.getSceneId()).toBe("scene-1");
    expect(store.getSceneName()).toBe("Loaded Scene");
    expect(store.isSceneDirty()).toBe(false);
  });

  it("autoloads the last scene once", async () => {
    stubLocalStorage({ "editor-last-scene-id": "scene-last" });
    const loadScene = vi.fn(async () => ({
      id: "scene-last",
      name: "Last Scene",
      data: {
        version: 1,
        entities: [
          {
            id: 1,
            components: {
              Meta: { name: "Autoloaded" },
            },
          },
        ],
      },
    }));
    const { world, store, controller } = createHarness({
      sceneStore: createSceneStore({ loadScene }),
    });

    await expect(controller.autoloadLastScene()).resolves.toBe(true);
    await expect(controller.autoloadLastScene()).resolves.toBe(false);

    expect(loadScene).toHaveBeenCalledOnce();
    expect(loadScene).toHaveBeenCalledWith("scene-last");
    expect(store.getSceneId()).toBe("scene-last");
    expect(store.getSceneName()).toBe("Last Scene");
    expect(findEntityByName(world, "Autoloaded")).toBeDefined();
  });

  it("opens the last scene on demand even after startup autoload ran", async () => {
    stubLocalStorage({ "editor-last-scene-id": "scene-last" });
    const loadScene = vi.fn(async () => ({
      id: "scene-last",
      name: "Last Scene",
      data: {
        version: 1,
        entities: [
          {
            id: 1,
            components: {
              Meta: { name: "Loaded Again" },
            },
          },
        ],
      },
    }));
    const { store, controller } = createHarness({
      sceneStore: createSceneStore({ loadScene }),
    });

    await expect(controller.autoloadLastScene()).resolves.toBe(true);
    await expect(controller.autoloadLastScene()).resolves.toBe(false);
    await expect(controller.openLastScene()).resolves.toBe(true);

    expect(loadScene).toHaveBeenCalledTimes(2);
    expect(store.getSceneId()).toBe("scene-last");
    expect(store.getSceneName()).toBe("Last Scene");
  });

  it("clears stale last-scene ids when autoload target is missing", async () => {
    stubLocalStorage({ "editor-last-scene-id": "scene-missing" });
    const loadScene = vi.fn(async () => {
      throw new ProjectSceneError(
        "not-found",
        "Scene file not found: scene-missing",
        "scene-missing"
      );
    });
    const { store, controller } = createHarness({
      sceneStore: createSceneStore({ loadScene }),
    });

    await expect(controller.autoloadLastScene()).resolves.toBe(false);

    expect(loadScene).toHaveBeenCalledOnce();
    expect(loadScene).toHaveBeenCalledWith("scene-missing");
    expect(store.getLastSceneId()).toBeNull();
    expect(store.getSceneId()).toBeNull();
    expect(controller.getState()).toEqual({ phase: "idle", lastError: null });
  });

  it("skips autoload quietly when the project folder did not restore", async () => {
    stubLocalStorage({ "editor-last-scene-id": "scene-last" });
    const loadScene = vi.fn();
    const { store, assetManifestStore, controller } = createHarness({
      projectOpen: false,
      sceneStore: createSceneStore({ loadScene }),
    });

    await expect(controller.autoloadLastScene()).resolves.toBe(false);

    expect(loadScene).not.toHaveBeenCalled();
    expect(assetManifestStore.load).not.toHaveBeenCalled();
    expect(store.getLastSceneId()).toBe("scene-last");
    expect(controller.getState()).toEqual({ phase: "idle", lastError: null });
  });

  it("keeps the current scene intact when opening malformed scene data fails", async () => {
    const loadScene = vi.fn(async () => {
      throw new ProjectSceneError(
        "invalid",
        "Scene file contains invalid JSON: scene-bad",
        "scene-bad"
      );
    });
    const { world, store, controller } = createHarness({
      sceneStore: createSceneStore({ loadScene }),
    });
    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Current Scene Object" });
    store.setScene("scene-current", "Current Scene");

    await expect(controller.openScene("scene-bad")).rejects.toThrow(
      "Scene file contains invalid JSON: scene-bad"
    );

    expect(loadScene).toHaveBeenCalledWith("scene-bad");
    expect(findEntityByName(world, "Current Scene Object")).toBe(entity);
    expect(store.getSceneId()).toBe("scene-current");
    expect(store.getSceneName()).toBe("Current Scene");
    expect(controller.getState()).toEqual({
      phase: "idle",
      lastError: "Scene file contains invalid JSON: scene-bad",
    });
  });

  it("resets to a clean new scene from the configured starter data", async () => {
    stubLocalStorage({ "editor-last-scene-id": "scene-current" });
    const { world, store, controller } = createHarness({
      createNewSceneData: () => ({
        version: 1,
        entities: [
          {
            id: 1,
            components: {
              Meta: { name: "Starter Camera" },
            },
          },
        ],
      }),
    });
    const stale = world.createEntity();
    world.setComponent(stale, "Meta", { name: "Edited Object" });
    store.selectEntity(stale);
    store.setScene("scene-current", "Current Scene");

    await expect(controller.newScene()).resolves.toBeUndefined();

    expect(findEntityByName(world, "Edited Object")).toBeUndefined();
    expect(findEntityByName(world, "Starter Camera")).toBeDefined();
    expect(store.getSelectedEntity()).toBeNull();
    expect(store.getSceneId()).toBeNull();
    expect(store.getSceneName()).toBeNull();
    expect(store.getLastSceneId()).toBeNull();
    expect(store.isSceneDirty()).toBe(false);
  });

  it("saves existing scenes and reports when a new scene needs a name", async () => {
    const updateScene = vi.fn(async (id: string, name: string, data: unknown) => ({
      id,
      name,
      data,
    }));
    const { world, store, controller } = createHarness({
      sceneStore: createSceneStore({ updateScene }),
    });
    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Saved Cube" });

    expect(await controller.saveScene()).toBe("needs-name");
    expect(updateScene).not.toHaveBeenCalled();

    store.setScene("scene-1", "Saved Scene");
    world.setComponent(entity, "Transform3D", {
      position: [2, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    expect(store.isSceneDirty()).toBe(true);

    await expect(controller.saveScene()).resolves.toBe("saved");
    expect(updateScene).toHaveBeenCalledOnce();
    const [id, name, data] = updateScene.mock.calls[0];
    expect(id).toBe("scene-1");
    expect(name).toBe("Saved Scene");
    expect(data).toMatchObject({
      entities: [
        {
          components: {
            Meta: { name: "Saved Cube" },
            Transform3D: { position: [2, 0, 0] },
          },
        },
      ],
    });
    expect(store.isSceneDirty()).toBe(false);
  });

  it("renames scenes without rewriting dirty current scene data", async () => {
    const savedData = { version: 1, entities: [] };
    const loadScene = vi.fn(async () => ({
      id: "scene-1",
      name: "Old Scene",
      data: savedData,
    }));
    const updateScene = vi.fn(async (id: string, name: string, data: unknown) => ({
      id,
      name,
      data,
    }));
    const { world, store, controller } = createHarness({
      sceneStore: createSceneStore({ loadScene, updateScene }),
    });

    store.setScene("scene-1", "Old Scene");
    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Unsaved Edit" });
    expect(store.isSceneDirty()).toBe(true);

    await expect(controller.renameScene("scene-1", " Renamed Scene ")).resolves.toMatchObject({
      id: "scene-1",
      name: "Renamed Scene",
    });

    expect(loadScene).toHaveBeenCalledWith("scene-1");
    expect(updateScene).toHaveBeenCalledWith(
      "scene-1",
      "Renamed Scene",
      savedData
    );
    expect(store.getSceneName()).toBe("Renamed Scene");
    expect(store.isSceneDirty()).toBe(true);
  });

  it("duplicates saved scene data without changing the open scene", async () => {
    const savedData = { version: 1, entities: [{ id: 7, components: {} }] };
    const loadScene = vi.fn(async () => ({
      id: "scene-source",
      name: "Source",
      data: savedData,
    }));
    const createScene = vi.fn(async (name: string, data: unknown) => ({
      id: "scene-copy",
      name,
      data,
    }));
    const { store, controller } = createHarness({
      sceneStore: createSceneStore({ loadScene, createScene }),
    });
    store.setScene("scene-current", "Current Scene");

    await expect(controller.duplicateScene("scene-source", " Source Copy ")).resolves.toMatchObject({
      id: "scene-copy",
      name: "Source Copy",
      data: savedData,
    });

    expect(loadScene).toHaveBeenCalledWith("scene-source");
    expect(createScene).toHaveBeenCalledWith("Source Copy", savedData);
    expect(store.getSceneId()).toBe("scene-current");
    expect(store.getSceneName()).toBe("Current Scene");
  });

  it("deletes non-current scenes without touching the open scene", async () => {
    const deleteScene = vi.fn(async () => undefined);
    const { world, store, controller } = createHarness({
      sceneStore: createSceneStore({ deleteScene }),
      createNewSceneData: () => ({
        version: 1,
        entities: [{ id: 1, components: { Meta: { name: "Starter" } } }],
      }),
    });
    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Current Object" });
    store.setScene("scene-current", "Current Scene");

    await expect(controller.deleteScene("scene-other")).resolves.toBeUndefined();

    expect(deleteScene).toHaveBeenCalledWith("scene-other");
    expect(findEntityByName(world, "Current Object")).toBe(entity);
    expect(findEntityByName(world, "Starter")).toBeUndefined();
    expect(store.getSceneId()).toBe("scene-current");
  });

  it("deletes the current scene and returns to a clean new scene", async () => {
    const deleteScene = vi.fn(async () => undefined);
    const { world, store, controller } = createHarness({
      sceneStore: createSceneStore({ deleteScene }),
      createNewSceneData: () => ({
        version: 1,
        entities: [{ id: 1, components: { Meta: { name: "Starter" } } }],
      }),
    });
    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Current Object" });
    store.setScene("scene-current", "Current Scene");

    await expect(controller.deleteScene("scene-current")).resolves.toBeUndefined();

    expect(deleteScene).toHaveBeenCalledWith("scene-current");
    expect(findEntityByName(world, "Current Object")).toBeUndefined();
    expect(findEntityByName(world, "Starter")).toBeDefined();
    expect(store.getSceneId()).toBeNull();
    expect(store.getSceneName()).toBeNull();
    expect(store.getLastSceneId()).toBeNull();
    expect(store.isSceneDirty()).toBe(false);
  });

  it("prepares serialized scene data before saving", async () => {
    const createScene = vi.fn(async (name: string, data: unknown) => ({
      id: "scene-new",
      name,
      data,
    }));
    const { world, controller } = createHarness({
      sceneStore: createSceneStore({ createScene }),
      prepareSceneDataForSave: (data) => {
        const scene = structuredClone(data) as {
          entities: Array<{
            components: {
              ModelRenderer?: { asset?: { uri?: string } };
            };
          }>;
        };
        const asset = scene.entities[0]?.components.ModelRenderer?.asset;
        if (asset) {
          asset.uri = "asset:models-robot";
        }
        return scene;
      },
    });
    const entity = world.createEntity();
    world.setComponent(entity, "ModelRenderer", {
      asset: {
        kind: "asset",
        type: "glb",
        uri: "models/Robot.glb",
        sub: "",
        options: {},
      },
    });

    await expect(controller.saveSceneAs("Portable")).resolves.toMatchObject({
      id: "scene-new",
      name: "Portable",
    });

    expect(createScene).toHaveBeenCalledOnce();
    expect(createScene.mock.calls[0]?.[0]).toBe("Portable");
    expect(createScene.mock.calls[0]?.[1]).toMatchObject({
      entities: [
        {
          components: {
            ModelRenderer: {
              asset: {
                uri: "asset:models-robot",
              },
            },
          },
        },
      ],
    });
  });

  it("creates save-as scenes and stores operation errors for subscribers", async () => {
    const sceneStore = createSceneStore({
      createScene: vi.fn(async () => ({
        id: "scene-new",
        name: "Named Scene",
        data: { version: 1, entities: [] },
      })),
      listScenes: vi.fn(async () => {
        throw new Error("Failed to fetch scene list");
      }),
    });
    const { store, controller } = createHarness({
      sceneStore,
    });
    const listener = vi.fn();
    const unsubscribe = controller.subscribe(listener);

    await expect(controller.saveSceneAs("  Named Scene  ")).resolves.toMatchObject({
      id: "scene-new",
      name: "Named Scene",
    });
    expect(store.getSceneId()).toBe("scene-new");
    expect(store.getSceneName()).toBe("Named Scene");
    expect(controller.getState()).toEqual({ phase: "idle", lastError: null });
    expect(listener).toHaveBeenCalled();

    await expect(controller.listScenes()).rejects.toThrow(
      "Failed to fetch scene list"
    );
    expect(controller.getState()).toEqual({
      phase: "idle",
      lastError: "Failed to fetch scene list",
    });

    unsubscribe();
  });
});
