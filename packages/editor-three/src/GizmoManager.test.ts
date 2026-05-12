import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createWorld } from "@fnayr/ecs";
import {
  RenderRuntime as ThreeBinding,
  threeEngineRegistry,
} from "@fnayr/three-engine";
import { EDITOR_LAYER } from "./editorConstants";
import { EditorCommandStack, editorStateRegistry } from "@fnayr/editor-core";
import { EditorStore } from "@fnayr/editor-core";
import { GizmoManager } from "./GizmoManager";

const testRegistry = {
  ...editorStateRegistry,
  ...threeEngineRegistry,
} as const;

type GizmoInternals = {
  controls: {
    dispatchEvent(event: { type: string; value?: boolean }): void;
    getMode(): string;
    object: THREE.Object3D | undefined;
    getRaycaster(): THREE.Raycaster;
    rotationSnap: number | null;
    scaleSnap: number | null;
    space: string;
    translationSnap: number | null;
  };
};

function createCanvas(): HTMLCanvasElement {
  return {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
    ownerDocument: { pointerLockElement: null },
    style: {},
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width: 100,
      height: 100,
      right: 100,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
  } as unknown as HTMLCanvasElement;
}

function createHarness() {
  const world = createWorld(testRegistry);
  const binding = new ThreeBinding(world);
  const store = new EditorStore(world);
  const commandStack = new EditorCommandStack(store);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const gizmo = new GizmoManager(
    world,
    binding,
    store,
    commandStack,
    camera,
    createCanvas()
  );
  const controls = (gizmo as unknown as GizmoInternals).controls;
  return { binding, camera, commandStack, controls, gizmo, store, world };
}

function disposeHarness(harness: ReturnType<typeof createHarness>): void {
  harness.gizmo.dispose();
  harness.commandStack.dispose();
  harness.store.dispose();
}

describe("GizmoManager", () => {
  it("keeps TransformControls picking enabled for editor-layer helpers", () => {
    const harness = createHarness();
    const { camera, controls } = harness;
    const raycaster = controls.getRaycaster();

    expect(raycaster.layers.isEnabled(EDITOR_LAYER)).toBe(true);

    const editorOnlyTarget = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial()
    );
    editorOnlyTarget.layers.set(EDITOR_LAYER);
    editorOnlyTarget.updateMatrixWorld();

    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
    expect(raycaster.intersectObject(editorOnlyTarget).length).toBeGreaterThan(
      0
    );

    editorOnlyTarget.geometry.dispose();
    (editorOnlyTarget.material as THREE.Material).dispose();
    disposeHarness(harness);
  });

  it("tracks transform mode, space, and snap state", () => {
    const harness = createHarness();
    const { controls, gizmo } = harness;
    const listener = vi.fn();
    const unsubscribe = gizmo.subscribe(listener);

    expect(gizmo.getToolState()).toEqual({
      mode: "translate",
      space: "world",
      snap: { translate: null, rotate: null, scale: null },
    });

    gizmo.setMode("rotate");
    expect(gizmo.getToolState().mode).toBe("rotate");
    expect(controls.getMode()).toBe("rotate");

    gizmo.setSpace("local");
    expect(gizmo.getToolState().space).toBe("local");
    expect(controls.space).toBe("local");

    gizmo.setSnap("translate", 0.5);
    gizmo.setSnap("rotate", 15);
    gizmo.setSnap("scale", 0.25);
    expect(gizmo.getToolState().snap).toEqual({
      translate: 0.5,
      rotate: 15,
      scale: 0.25,
    });
    expect(controls.translationSnap).toBe(0.5);
    expect(controls.rotationSnap).toBeCloseTo(Math.PI / 12);
    expect(controls.scaleSnap).toBe(0.25);

    gizmo.setSnap("scale", null);
    expect(gizmo.getToolState().snap.scale).toBeNull();
    expect(controls.scaleSnap).toBeNull();
    expect(listener).toHaveBeenCalledTimes(6);

    unsubscribe();
    disposeHarness(harness);
  });

  it("previews drag changes without dirtying and commits one undo command", () => {
    const harness = createHarness();
    const { binding, commandStack, controls, gizmo, store, world } = harness;
    const entity = world.createEntity();
    const object = new THREE.Object3D();
    world.setComponent(entity, "Transform3D", {
      position: [0, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    binding.set(entity, object);
    store.selectEntity(entity);
    commandStack.markClean();

    expect(gizmo.attachedEntity).toBe(entity);
    expect(controls.object).toBe(object);

    controls.dispatchEvent({ type: "dragging-changed", value: true });
    object.position.set(1, 2, 3);
    controls.dispatchEvent({ type: "objectChange" });

    expect(world.getComponent(entity, "Transform3D")?.position).toEqual([
      1, 2, 3,
    ]);
    expect(store.isSceneDirty()).toBe(false);
    expect(commandStack.getState().canUndo).toBe(false);

    object.position.set(4, 5, 6);
    controls.dispatchEvent({ type: "objectChange" });
    controls.dispatchEvent({ type: "dragging-changed", value: false });

    expect(world.getComponent(entity, "Transform3D")?.position).toEqual([
      4, 5, 6,
    ]);
    expect(store.isSceneDirty()).toBe(true);
    expect(commandStack.getState().undoLabel).toBe("Move Entity");

    commandStack.undo();
    expect(world.getComponent(entity, "Transform3D")?.position).toEqual([
      0, 0, 0,
    ]);
    expect(store.isSceneDirty()).toBe(false);

    disposeHarness(harness);
  });

  it("does not attach transform controls to locked selected entities", () => {
    const harness = createHarness();
    const { binding, controls, gizmo, store, world } = harness;
    const entity = world.createEntity();
    const object = new THREE.Object3D();
    world.setComponent(entity, "Transform3D", {
      position: [0, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    world.setComponent(entity, "EditorLocked");
    binding.set(entity, object);

    store.selectEntity(entity);
    gizmo.tick();

    expect(gizmo.attachedEntity).toBeNull();
    expect(gizmo.attachedEntities).toEqual([]);
    expect(controls.object).toBeUndefined();

    disposeHarness(harness);
  });

  it("moves multiple selected entities from a shared pivot in one command", () => {
    const harness = createHarness();
    const { binding, commandStack, controls, gizmo, store, world } = harness;
    const first = world.createEntity();
    const second = world.createEntity();
    const firstObject = new THREE.Object3D();
    const secondObject = new THREE.Object3D();
    firstObject.position.set(0, 0, 0);
    secondObject.position.set(10, 0, 0);
    world.setComponent(first, "Transform3D", {
      position: [0, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    world.setComponent(second, "Transform3D", {
      position: [10, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    binding.set(first, firstObject);
    binding.set(second, secondObject);
    store.selectEntities([first, second]);
    commandStack.markClean();

    expect(gizmo.attachedEntities).toEqual([first, second]);
    expect(controls.object).not.toBe(firstObject);
    expect(controls.object).not.toBe(secondObject);

    controls.dispatchEvent({ type: "dragging-changed", value: true });
    controls.object!.position.x += 2;
    controls.dispatchEvent({ type: "objectChange" });

    expect(world.getComponent(first, "Transform3D")?.position).toEqual([
      2, 0, 0,
    ]);
    expect(world.getComponent(second, "Transform3D")?.position).toEqual([
      12, 0, 0,
    ]);
    expect(store.isSceneDirty()).toBe(false);

    controls.dispatchEvent({ type: "dragging-changed", value: false });

    expect(commandStack.getState().undoLabel).toBe("Move Entities");
    expect(store.isSceneDirty()).toBe(true);

    commandStack.undo();
    expect(world.getComponent(first, "Transform3D")?.position).toEqual([
      0, 0, 0,
    ]);
    expect(world.getComponent(second, "Transform3D")?.position).toEqual([
      10, 0, 0,
    ]);

    disposeHarness(harness);
  });
});
