import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWorld, type EcsWorld } from "../engine/ecs/world";
import { Hierarchy } from "../engine/ecs/hierarchy";
import { renderingRegistry } from "../engine/rendering/components";
import type { ProjectFolder } from "./ProjectFolder";
import type { AssetManifestStore } from "./AssetManifestStore";
import { EditorStore } from "./EditorStore";
import { EditorSceneController } from "./EditorSceneController";

type Registry = typeof renderingRegistry;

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

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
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

function createHarness(options: {
  projectReady?: Promise<void>;
  projectOpen?: boolean;
  fetchImpl: typeof fetch;
  loadManifest?: () => Promise<boolean>;
}) {
  const world = createWorld(renderingRegistry);
  const hierarchy = new Hierarchy(world);
  const store = new EditorStore(world);
  const projectFolder = {
    get isOpen() {
      return options.projectOpen ?? true;
    },
  } as ProjectFolder;
  const assetManifestStore = {
    load: vi.fn(options.loadManifest ?? (async () => true)),
  } as unknown as AssetManifestStore;
  const controller = new EditorSceneController({
    world,
    hierarchy,
    store,
    projectFolder,
    assetManifestStore,
    projectReady: options.projectReady ?? Promise.resolve(),
    fetchImpl: options.fetchImpl,
  });

  return { world, hierarchy, store, assetManifestStore, controller };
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
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      calls.push(`fetch:${String(input)}`);
      return jsonResponse({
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
      });
    }) as unknown as typeof fetch;
    const { world, store, assetManifestStore, controller } = createHarness({
      projectReady: ready.promise,
      fetchImpl,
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
    expect(calls).toEqual(["manifest", "fetch:/api/scenes/scene-1"]);
    expect(findEntityByName(world, "Stale")).toBeUndefined();
    expect(findEntityByName(world, "Loaded Model")).toBeDefined();
    expect(store.getSelectedEntity()).toBeNull();
    expect(store.getSceneId()).toBe("scene-1");
    expect(store.getSceneName()).toBe("Loaded Scene");
    expect(store.isSceneDirty()).toBe(false);
  });

  it("autoloads the last scene once", async () => {
    stubLocalStorage({ "editor-last-scene-id": "scene-last" });
    const fetchMock = vi.fn(async () =>
      jsonResponse({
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
      })
    );
    const { world, store, controller } = createHarness({
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    await expect(controller.autoloadLastScene()).resolves.toBe(true);
    await expect(controller.autoloadLastScene()).resolves.toBe(false);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [autoloadUrl] = fetchMock.mock.calls[0] as unknown as [string];
    expect(autoloadUrl).toBe("/api/scenes/scene-last");
    expect(store.getSceneId()).toBe("scene-last");
    expect(store.getSceneName()).toBe("Last Scene");
    expect(findEntityByName(world, "Autoloaded")).toBeDefined();
  });

  it("saves existing scenes and reports when a new scene needs a name", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    const { world, store, controller } = createHarness({
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Saved Cube" });

    expect(await controller.saveScene()).toBe("needs-name");
    expect(fetchMock).not.toHaveBeenCalled();

    store.setScene("scene-1", "Saved Scene");
    world.setComponent(entity, "Transform3D", {
      position: [2, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    expect(store.isSceneDirty()).toBe(true);

    await expect(controller.saveScene()).resolves.toBe("saved");
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("/api/scenes/scene-1");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(String(init.body))).toMatchObject({
      name: "Saved Scene",
      data: {
        entities: [
          {
            components: {
              Meta: { name: "Saved Cube" },
              Transform3D: { position: [2, 0, 0] },
            },
          },
        ],
      },
    });
    expect(store.isSceneDirty()).toBe(false);
  });

  it("creates save-as scenes and stores operation errors for subscribers", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          id: "scene-new",
          name: "Named Scene",
          data: { version: 1, entities: [] },
        })
      )
      .mockResolvedValueOnce(new Response(null, { status: 500 }));
    const { store, controller } = createHarness({
      fetchImpl: fetchMock as unknown as typeof fetch,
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
