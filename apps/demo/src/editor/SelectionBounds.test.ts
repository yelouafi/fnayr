import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { createWorld } from "../engine/ecs/world";
import { renderingRegistry } from "../engine/rendering/components";
import { ThreeBinding } from "../engine/rendering/binding";
import { EDITOR_LAYER } from "../engine/rendering/constants";
import { EditorStore } from "./EditorStore";
import { SelectionBounds } from "./SelectionBounds";

function selectionHelpers(scene: THREE.Scene): THREE.Object3D[] {
  return scene.children.filter(
    (child) => child.userData.editorSelectionBounds === true
  );
}

describe("SelectionBounds", () => {
  it("adds editor-layer bounds for the selected render object", () => {
    const world = createWorld(renderingRegistry);
    const binding = new ThreeBinding(world);
    const store = new EditorStore(world);
    const bounds = new SelectionBounds(binding, store);
    const entity = world.createEntity();
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial()
    );
    mesh.userData.entityId = entity;
    binding.set(entity, mesh);
    binding.scene.add(mesh);

    store.selectEntity(entity);
    bounds.tick();

    const [helper] = selectionHelpers(binding.scene);
    expect(helper).toBeDefined();
    expect(helper.userData.editorOnly).toBe(true);
    expect(helper.layers.isEnabled(EDITOR_LAYER)).toBe(true);
    expect(helper.layers.isEnabled(0)).toBe(false);
    expect(helper.visible).toBe(true);

    bounds.dispose();
    store.dispose();
  });

  it("clears bounds when selection is cleared or has no render object", () => {
    const world = createWorld(renderingRegistry);
    const binding = new ThreeBinding(world);
    const store = new EditorStore(world);
    const bounds = new SelectionBounds(binding, store);
    const entity = world.createEntity();
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial()
    );
    mesh.userData.entityId = entity;
    binding.set(entity, mesh);
    binding.scene.add(mesh);

    store.selectEntity(entity);
    bounds.tick();
    expect(selectionHelpers(binding.scene)).toHaveLength(1);

    store.selectEntity(null);
    bounds.tick();
    expect(selectionHelpers(binding.scene)).toHaveLength(0);

    store.selectEntity(world.createEntity());
    bounds.tick();
    expect(selectionHelpers(binding.scene)).toHaveLength(0);

    bounds.dispose();
    store.dispose();
  });
});
