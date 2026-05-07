import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWorld } from "../engine/ecs/world";
import {
  renderingRegistry,
  renderingResources,
} from "../engine/rendering/components";
import { EditorStore } from "./EditorStore";

function stubLocalStorage() {
  const values = new Map<string, string>();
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

describe("EditorStore scene dirty state", () => {
  beforeEach(() => {
    stubLocalStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("marks the scene dirty for authored component changes and destruction", () => {
    const world = createWorld(renderingRegistry);
    const store = new EditorStore(world);

    expect(store.isSceneDirty()).toBe(false);

    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Cube" });
    expect(store.isSceneDirty()).toBe(true);

    store.markClean();
    world.destroyEntity(entity);
    expect(store.isSceneDirty()).toBe(true);

    store.dispose();
  });

  it("does not mark dirty for selection or runtime resources", () => {
    const world = createWorld(renderingRegistry, {
      resources: renderingResources,
    });
    const store = new EditorStore(world);
    const entity = world.createEntity();

    store.selectEntity(entity);
    expect(store.isSceneDirty()).toBe(false);

    world.setResource("LoadingState", {
      pending: 1,
      ready: 0,
      failed: 0,
      total: 1,
      blockGameplay: false,
    });
    expect(store.isSceneDirty()).toBe(false);

    store.dispose();
  });

  it("tracks focused components as selection state without dirtying the scene", () => {
    const world = createWorld(renderingRegistry);
    const store = new EditorStore(world);
    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Box" });
    store.markClean();

    const listener = vi.fn();
    const unsubscribe = store.subscribeSelection(listener);
    store.focusEntityComponent(entity, "MeshRenderer");

    expect(store.getSelectedEntity()).toBe(entity);
    expect(store.getSelectedComponentType()).toBe("MeshRenderer");
    expect(store.isSceneDirty()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    store.clearSelectedComponentType();
    expect(store.getSelectedComponentType()).toBeNull();
    expect(store.isSceneDirty()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    store.dispose();
  });

  it("suppresses load/setup mutations and clears dirty when scene metadata is set", () => {
    const world = createWorld(renderingRegistry);
    const store = new EditorStore(world);

    store.runWithoutDirty(() => {
      const entity = world.createEntity();
      world.setComponent(entity, "Meta", { name: "Loaded" });
    });
    expect(store.isSceneDirty()).toBe(false);

    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Edited" });
    expect(store.isSceneDirty()).toBe(true);

    store.setScene("scene-1", "Saved Scene");
    expect(store.getSceneId()).toBe("scene-1");
    expect(store.getSceneName()).toBe("Saved Scene");
    expect(store.getLastSceneId()).toBe("scene-1");
    expect(store.isSceneDirty()).toBe(false);

    store.dispose();
  });
});
