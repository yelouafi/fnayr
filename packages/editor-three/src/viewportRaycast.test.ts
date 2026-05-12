import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { createWorld } from "@fnayr/ecs";
import {
  RenderRuntime as ThreeBinding,
  threeEngineRegistry,
} from "@fnayr/three-engine";
import { EDITOR_LAYER } from "./editorConstants";
import { pickEntity } from "./viewportRaycast";

function createCamera(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(0, 0, 0);
  camera.lookAt(0, 0, -1);
  camera.updateMatrixWorld(true);
  return camera;
}

function createCanvas(): HTMLCanvasElement {
  return {
    getBoundingClientRect: () =>
      ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 100,
        bottom: 100,
        width: 100,
        height: 100,
      }) as DOMRect,
  } as HTMLCanvasElement;
}

function centerClick(): PointerEvent {
  return { clientX: 50, clientY: 50 } as PointerEvent;
}

function addBox(
  binding: ThreeBinding<typeof threeEngineRegistry>,
  entity: number,
  position: [number, number, number]
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial()
  );
  mesh.userData.entityId = entity;
  mesh.position.fromArray(position);
  mesh.updateMatrixWorld(true);
  binding.set(entity, mesh);
  binding.scene.add(mesh);
  return mesh;
}

describe("viewportRaycast", () => {
  it("picks the first rendered ECS entity under the pointer", () => {
    const world = createWorld(threeEngineRegistry);
    const binding = new ThreeBinding(world);
    const camera = createCamera();
    const entity = world.createEntity();
    addBox(binding, entity, [0, 0, -5]);

    expect(pickEntity(centerClick(), createCanvas(), camera, binding)).toBe(
      entity
    );
  });

  it("maps GLB child mesh hits back to the owning model entity", () => {
    const world = createWorld(threeEngineRegistry);
    const binding = new ThreeBinding(world);
    const camera = createCamera();
    const entity = world.createEntity();
    const root = new THREE.Group();
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial()
    );
    root.userData.entityId = entity;
    root.position.set(0, 0, -5);
    root.add(mesh);
    root.updateMatrixWorld(true);
    binding.set(entity, root);
    binding.scene.add(root);

    expect(pickEntity(centerClick(), createCanvas(), camera, binding)).toBe(
      entity
    );
  });

  it("skips editor-only hits and continues to scene objects behind them", () => {
    const world = createWorld(threeEngineRegistry);
    const binding = new ThreeBinding(world);
    const camera = createCamera();
    const selectedEntity = world.createEntity();
    const editorEntity = world.createEntity();
    addBox(binding, selectedEntity, [0, 0, -6]);
    const editorBox = addBox(binding, editorEntity, [0, 0, -3]);
    editorBox.userData.editorOnly = true;

    expect(pickEntity(centerClick(), createCanvas(), camera, binding)).toBe(
      selectedEntity
    );
  });

  it("skips invisible hits and continues to scene objects behind them", () => {
    const world = createWorld(threeEngineRegistry);
    const binding = new ThreeBinding(world);
    const camera = createCamera();
    const visibleEntity = world.createEntity();
    const hiddenEntity = world.createEntity();
    addBox(binding, visibleEntity, [0, 0, -6]);
    const hiddenBox = addBox(binding, hiddenEntity, [0, 0, -3]);
    hiddenBox.visible = false;

    expect(pickEntity(centerClick(), createCanvas(), camera, binding)).toBe(
      visibleEntity
    );
  });

  it("ignores editor-layer objects and returns null for empty clicks", () => {
    const world = createWorld(threeEngineRegistry);
    const binding = new ThreeBinding(world);
    const camera = createCamera();
    const editorEntity = world.createEntity();
    const editorBox = addBox(binding, editorEntity, [0, 0, -3]);
    editorBox.layers.set(EDITOR_LAYER);

    expect(pickEntity(centerClick(), createCanvas(), camera, binding)).toBeNull();
  });
});
