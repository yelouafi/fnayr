import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { createWorld } from "../engine/ecs/world";
import { renderingRegistry } from "../engine/rendering/components";
import { ThreeBinding } from "../engine/rendering/binding";
import { EDITOR_LAYER } from "../engine/rendering/constants";
import { EditorStore } from "./EditorStore";
import { SelectionBounds } from "./SelectionBounds";

function selectionHelpers(scene: THREE.Scene): THREE.Object3D[] {
  const helpers: THREE.Object3D[] = [];
  scene.traverse((child) => {
    if (child.userData.editorSelectionBounds === true) {
      helpers.push(child);
    }
  });
  return helpers;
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
    expect(helper.parent).toBe(mesh);
    expect(helper.userData.editorOnly).toBe(true);
    expect(helper.layers.isEnabled(EDITOR_LAYER)).toBe(true);
    expect(helper.layers.isEnabled(0)).toBe(false);
    expect(helper.visible).toBe(true);

    bounds.dispose();
    store.dispose();
  });

  it("uses selected-object local bounds instead of a world-space AABB", () => {
    const world = createWorld(renderingRegistry);
    const binding = new ThreeBinding(world);
    const store = new EditorStore(world);
    const bounds = new SelectionBounds(binding, store);
    const entity = world.createEntity();
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(2, 1, 0.5),
      new THREE.MeshBasicMaterial()
    );
    mesh.userData.entityId = entity;
    mesh.rotation.y = Math.PI / 4;
    binding.set(entity, mesh);
    binding.scene.add(mesh);

    store.selectEntity(entity);
    bounds.tick();

    const [helper] = selectionHelpers(binding.scene);
    expect(helper.parent).toBe(mesh);
    expect(helper.position.toArray()).toEqual([0, 0, 0]);
    expect(helper.scale.toArray()).toEqual([2, 1, 0.5]);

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
