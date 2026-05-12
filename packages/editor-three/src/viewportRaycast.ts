import * as THREE from "three";
import type { RenderRuntime as ThreeBinding } from "@fnayr/three-engine";
import type { ComponentRegistry } from "@fnayr/ecs";

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function hasNonPickableAncestor(object: THREE.Object3D): boolean {
  let current: THREE.Object3D | null = object;
  while (current) {
    if (current.userData.editorOnly === true || !current.visible) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

/**
 * Raycast into the scene and return the entityId of the first hit mesh, or null.
 */
export function pickEntity<R extends ComponentRegistry>(
  event: PointerEvent,
  canvas: HTMLCanvasElement,
  camera: THREE.Camera,
  binding: ThreeBinding<R>
): number | null {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

  raycaster.setFromCamera(pointer, camera);
  const intersects = raycaster.intersectObjects(binding.scene.children, true);

  for (const hit of intersects) {
    if (hasNonPickableAncestor(hit.object)) {
      continue;
    }

    let obj: THREE.Object3D | null = hit.object;
    while (obj) {
      const entityId = obj.userData.entityId;
      if (typeof entityId === "number" && binding.has(entityId)) {
        return entityId;
      }
      obj = obj.parent;
    }
  }

  return null;
}
