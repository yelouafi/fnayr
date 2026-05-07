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
    getRaycaster(): THREE.Raycaster;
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

describe("GizmoManager", () => {
  it("keeps TransformControls picking enabled for editor-layer helpers", () => {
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
    gizmo.dispose();
    commandStack.dispose();
    store.dispose();
  });
});
