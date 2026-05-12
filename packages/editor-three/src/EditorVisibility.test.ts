import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { createWorld, Hierarchy } from "@fnayr/ecs";
import { editorStateRegistry, EDITOR_HIDDEN } from "@fnayr/editor-core";
import {
  RenderRuntime as ThreeBinding,
  threeEngineRegistry,
} from "@fnayr/three-engine";
import {
  createEditorVisibilitySyncSystem,
  isEditorEntityVisible,
} from "./EditorVisibility";

const registry = {
  ...editorStateRegistry,
  ...threeEngineRegistry,
} as const;

describe("EditorVisibility", () => {
  it("syncs EditorHidden to tracked Three object visibility", () => {
    const world = createWorld(registry);
    const binding = new ThreeBinding(world);
    const visibilitySync = createEditorVisibilitySyncSystem(binding);
    const entity = world.createEntity();
    const object = new THREE.Object3D();
    binding.set(entity, object);

    visibilitySync(world, 0, {} as never);
    expect(object.visible).toBe(true);

    world.setComponent(entity, EDITOR_HIDDEN);
    visibilitySync(world, 0, {} as never);
    expect(object.visible).toBe(false);

    world.removeComponent(entity, EDITOR_HIDDEN);
    visibilitySync(world, 0, {} as never);
    expect(object.visible).toBe(true);
  });

  it("hides descendants of hidden hierarchy ancestors", () => {
    const world = createWorld(registry);
    const hierarchy = new Hierarchy(world);
    const binding = new ThreeBinding(world);
    const visibilitySync = createEditorVisibilitySyncSystem(binding, {
      hierarchy,
    });
    const parent = world.createEntity();
    const child = world.createEntity();
    const parentObject = new THREE.Object3D();
    const childObject = new THREE.Object3D();
    hierarchy.setParent(child, parent);
    binding.set(parent, parentObject);
    binding.set(child, childObject);

    world.setComponent(parent, EDITOR_HIDDEN);
    visibilitySync(world, 0, {} as never);

    expect(isEditorEntityVisible(world, parent, hierarchy)).toBe(false);
    expect(isEditorEntityVisible(world, child, hierarchy)).toBe(false);
    expect(parentObject.visible).toBe(false);
    expect(childObject.visible).toBe(false);

    world.removeComponent(parent, EDITOR_HIDDEN);
    visibilitySync(world, 0, {} as never);
    expect(parentObject.visible).toBe(true);
    expect(childObject.visible).toBe(true);
  });
});
