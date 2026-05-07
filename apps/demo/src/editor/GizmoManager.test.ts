import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createWorld } from "../engine/ecs/world";
import { renderingRegistry } from "../engine/rendering/components";
import { ThreeBinding } from "../engine/rendering/binding";
import { EDITOR_LAYER } from "../engine/rendering/constants";
import { EditorCommandStack } from "./EditorCommandStack";
import { EditorStore } from "./EditorStore";
import { GizmoManager } from "./GizmoManager";

type GizmoInternals = {
  controls: {
    getMode(): string;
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
  const world = createWorld(renderingRegistry);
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
});
