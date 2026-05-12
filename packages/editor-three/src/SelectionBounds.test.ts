import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { createWorld } from "@fnayr/ecs";
import {
  RenderRuntime as ThreeBinding,
  threeEngineRegistry,
} from "@fnayr/three-engine";
import { EDITOR_LAYER } from "./editorConstants";
import { EditorStore, editorStateRegistry } from "@fnayr/editor-core";
import { HoverBounds, SelectionBounds } from "./SelectionBounds";

const testRegistry = {
  ...editorStateRegistry,
  ...threeEngineRegistry,
} as const;

function selectionHelpers(scene: THREE.Scene): THREE.Object3D[] {
  const helpers: THREE.Object3D[] = [];
  scene.traverse((child) => {
    if (child.userData.editorSelectionBounds === true) {
      helpers.push(child);
    }
  });
  return helpers;
}

function hoverHelpers(scene: THREE.Scene): THREE.Object3D[] {
  const helpers: THREE.Object3D[] = [];
  scene.traverse((child) => {
    if (child.userData.editorHoverBounds === true) {
      helpers.push(child);
    }
  });
  return helpers;
}

function createFullySkinnedBox(width: number): THREE.SkinnedMesh {
  const geometry = new THREE.BoxGeometry(width, 1, 1);
  const vertexCount = geometry.getAttribute("position").count;
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  for (let i = 0; i < vertexCount; i++) {
    skinIndices.push(0, 0, 0, 0);
    skinWeights.push(1, 0, 0, 0);
  }
  geometry.setAttribute(
    "skinIndex",
    new THREE.Uint16BufferAttribute(skinIndices, 4)
  );
  geometry.setAttribute(
    "skinWeight",
    new THREE.Float32BufferAttribute(skinWeights, 4)
  );

  const bone = new THREE.Bone();
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.add(bone);
  mesh.bind(new THREE.Skeleton([bone]));
  bone.scale.x = 0.2;
  return mesh;
}

describe("SelectionBounds", () => {
  it("adds editor-layer bounds for the selected render object", () => {
    const world = createWorld(testRegistry);
    const binding = new ThreeBinding(world);
    const store = new EditorStore(world);
    const bounds = new SelectionBounds(binding, store, world);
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
    const world = createWorld(threeEngineRegistry);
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

  it("draws one aggregate bound for selected model roots", () => {
    const world = createWorld(threeEngineRegistry);
    const binding = new ThreeBinding(world);
    const store = new EditorStore(world);
    const bounds = new SelectionBounds(binding, store);
    const entity = world.createEntity();
    const root = new THREE.Group();
    const leftMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial()
    );
    const rightMesh = new THREE.Mesh(
      new THREE.BoxGeometry(2, 0.5, 0.5),
      new THREE.MeshBasicMaterial()
    );
    root.userData.entityId = entity;
    leftMesh.position.x = -5;
    rightMesh.position.x = 5;
    root.add(leftMesh, rightMesh);
    binding.set(entity, root);
    binding.scene.add(root);

    store.selectEntity(entity);
    bounds.tick();

    const helpers = selectionHelpers(binding.scene);
    expect(helpers).toHaveLength(1);
    expect(helpers[0].parent).toBe(root);
    expect(helpers[0].scale.x).toBeCloseTo(11.5);
    expect(helpers[0].scale.y).toBeCloseTo(1);
    expect(helpers[0].scale.z).toBeCloseTo(1);

    bounds.dispose();
    store.dispose();
  });

  it("draws one world-space aggregate bound for multi-selection", () => {
    const world = createWorld(threeEngineRegistry);
    const binding = new ThreeBinding(world);
    const store = new EditorStore(world);
    const bounds = new SelectionBounds(binding, store);
    const first = world.createEntity();
    const second = world.createEntity();
    const firstMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial()
    );
    const secondMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial()
    );
    firstMesh.position.x = -2;
    secondMesh.position.x = 3;
    binding.set(first, firstMesh);
    binding.set(second, secondMesh);
    binding.scene.add(firstMesh, secondMesh);

    store.selectEntities([first, second]);
    bounds.tick();

    const helpers = selectionHelpers(binding.scene);
    expect(helpers).toHaveLength(1);
    expect(helpers[0].parent).toBe(binding.scene);
    expect(helpers[0].position.x).toBeCloseTo(0.5);
    expect(helpers[0].scale.x).toBeCloseTo(6);

    bounds.dispose();
    store.dispose();
  });

  it("ignores editor-only and invisible descendant geometry", () => {
    const world = createWorld(threeEngineRegistry);
    const binding = new ThreeBinding(world);
    const store = new EditorStore(world);
    const bounds = new SelectionBounds(binding, store);
    const entity = world.createEntity();
    const root = new THREE.Group();
    root.userData.entityId = entity;
    root.add(
      new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshBasicMaterial()
      )
    );

    const editorOnlyGroup = new THREE.Group();
    editorOnlyGroup.userData.editorOnly = true;
    editorOnlyGroup.add(
      new THREE.Mesh(
        new THREE.BoxGeometry(100, 100, 100),
        new THREE.MeshBasicMaterial()
      )
    );
    root.add(editorOnlyGroup);

    const hiddenGroup = new THREE.Group();
    hiddenGroup.visible = false;
    hiddenGroup.add(
      new THREE.Mesh(
        new THREE.BoxGeometry(200, 200, 200),
        new THREE.MeshBasicMaterial()
      )
    );
    root.add(hiddenGroup);

    binding.set(entity, root);
    binding.scene.add(root);

    store.selectEntity(entity);
    bounds.tick();

    const [helper] = selectionHelpers(binding.scene);
    expect(helper.scale.toArray()).toEqual([1, 1, 1]);

    bounds.dispose();
    store.dispose();
  });

  it("uses posed skinned mesh bounds instead of static rest geometry", () => {
    const world = createWorld(threeEngineRegistry);
    const binding = new ThreeBinding(world);
    const store = new EditorStore(world);
    const bounds = new SelectionBounds(binding, store);
    const entity = world.createEntity();
    const root = new THREE.Group();
    root.userData.entityId = entity;
    root.add(createFullySkinnedBox(10));
    binding.set(entity, root);
    binding.scene.add(root);

    store.selectEntity(entity);
    bounds.tick();

    const [helper] = selectionHelpers(binding.scene);
    expect(helper.scale.x).toBeCloseTo(2);
    expect(helper.scale.y).toBeCloseTo(1);
    expect(helper.scale.z).toBeCloseTo(1);

    bounds.dispose();
    store.dispose();
  });

  it("clears bounds when selection is cleared or has no render object", () => {
    const world = createWorld(threeEngineRegistry);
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

  it("adds editor-layer bounds for the hovered render object", () => {
    const world = createWorld(testRegistry);
    const binding = new ThreeBinding(world);
    const store = new EditorStore(world);
    const bounds = new HoverBounds(binding, store, world);
    const entity = world.createEntity();
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial()
    );
    mesh.userData.entityId = entity;
    binding.set(entity, mesh);
    binding.scene.add(mesh);

    store.setHoveredEntity(entity);
    bounds.tick();

    const [helper] = hoverHelpers(binding.scene);
    expect(helper).toBeDefined();
    expect(helper.parent).toBe(mesh);
    expect(helper.userData.editorOnly).toBe(true);
    expect(helper.layers.isEnabled(EDITOR_LAYER)).toBe(true);
    expect(helper.layers.isEnabled(0)).toBe(false);
    expect(helper.visible).toBe(true);

    bounds.dispose();
    store.dispose();
  });

  it("does not draw hover bounds for selected entities", () => {
    const world = createWorld(testRegistry);
    const binding = new ThreeBinding(world);
    const store = new EditorStore(world);
    const bounds = new HoverBounds(binding, store, world);
    const entity = world.createEntity();
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial()
    );
    binding.set(entity, mesh);
    binding.scene.add(mesh);

    store.selectEntity(entity);
    store.setHoveredEntity(entity);
    bounds.tick();
    expect(hoverHelpers(binding.scene)).toHaveLength(0);

    store.selectEntity(null);
    bounds.tick();
    expect(hoverHelpers(binding.scene)).toHaveLength(1);

    store.setHoveredEntity(null);
    bounds.tick();
    expect(hoverHelpers(binding.scene)).toHaveLength(0);

    bounds.dispose();
    store.dispose();
  });
});
