import * as THREE from "three";
import type { ComponentRegistry } from "../engine/ecs/types";
import type { ThreeBinding } from "../engine/rendering/binding";
import { EDITOR_LAYER } from "../engine/rendering/constants";
import type { EditorStore } from "./EditorStore";

const tempBox = new THREE.Box3();
const tempLocalBox = new THREE.Box3();
const tempMatrix = new THREE.Matrix4();
const tempInverseMatrix = new THREE.Matrix4();
const tempCenter = new THREE.Vector3();
const tempSize = new THREE.Vector3();

function isMeshLike(object: THREE.Object3D): object is THREE.Mesh {
  return (object as THREE.Mesh).isMesh === true;
}

function isSkinnedMeshLike(
  object: THREE.Object3D
): object is THREE.SkinnedMesh {
  return (object as THREE.SkinnedMesh).isSkinnedMesh === true;
}

function hasFiniteBox(box: THREE.Box3): boolean {
  return (
    !box.isEmpty() &&
    Number.isFinite(box.min.x) &&
    Number.isFinite(box.min.y) &&
    Number.isFinite(box.min.z) &&
    Number.isFinite(box.max.x) &&
    Number.isFinite(box.max.y) &&
    Number.isFinite(box.max.z)
  );
}

function hasRenderablePath(
  root: THREE.Object3D,
  object: THREE.Object3D
): boolean {
  let current: THREE.Object3D | null = object;
  while (current) {
    if (current.userData.editorOnly === true || !current.visible) {
      return false;
    }
    if (current === root) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

function getMeshLocalBounds(
  object: THREE.Mesh,
  target: THREE.Box3
): boolean {
  const geometry = object.geometry;
  const position = geometry.getAttribute("position");
  if (!position || position.count === 0) {
    return false;
  }

  if (isSkinnedMeshLike(object)) {
    object.computeBoundingBox();
    if (!object.boundingBox) {
      return false;
    }
    target.copy(object.boundingBox);
    return hasFiniteBox(target);
  }

  if (!geometry.boundingBox) {
    geometry.computeBoundingBox();
  }
  if (!geometry.boundingBox) {
    return false;
  }

  target.copy(geometry.boundingBox);
  return hasFiniteBox(target);
}

export function computeRenderableLocalBounds(
  root: THREE.Object3D,
  target: THREE.Box3
): boolean {
  root.updateWorldMatrix(true, true);
  tempInverseMatrix.copy(root.matrixWorld).invert();
  target.makeEmpty();

  root.traverse((object) => {
    if (!isMeshLike(object) || !hasRenderablePath(root, object)) {
      return;
    }

    if (!getMeshLocalBounds(object, tempLocalBox)) {
      return;
    }

    tempMatrix.multiplyMatrices(tempInverseMatrix, object.matrixWorld);
    tempLocalBox.applyMatrix4(tempMatrix);
    target.union(tempLocalBox);
  });

  return hasFiniteBox(target);
}

export function computeRenderableWorldBounds(
  root: THREE.Object3D,
  target: THREE.Box3
): boolean {
  if (!computeRenderableLocalBounds(root, target)) {
    return false;
  }
  target.applyMatrix4(root.matrixWorld);
  return hasFiniteBox(target);
}

function createHelper(): THREE.LineSegments {
  const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
  const geometry = new THREE.EdgesGeometry(boxGeometry);
  boxGeometry.dispose();
  const material = new THREE.LineBasicMaterial({
    color: 0xf2a93b,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    opacity: 0.9,
  });
  const helper = new THREE.LineSegments(geometry, material);
  helper.userData.editorOnly = true;
  helper.userData.editorSelectionBounds = true;
  helper.raycast = () => {};
  helper.layers.set(EDITOR_LAYER);
  helper.renderOrder = 10_000;
  return helper;
}

function disposeHelper(helper: THREE.LineSegments): void {
  helper.removeFromParent();
  helper.geometry.dispose();
  if (Array.isArray(helper.material)) {
    helper.material.forEach((material) => material.dispose());
  } else {
    helper.material.dispose();
  }
}

export class SelectionBounds<R extends ComponentRegistry> {
  private helper: THREE.LineSegments | null = null;
  private helperObject: THREE.Object3D | null = null;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly binding: ThreeBinding<R>,
    private readonly store: EditorStore<R>
  ) {
    this.unsubscribe = store.subscribeSelection(() => this.syncToSelection());
    this.syncToSelection();
  }

  tick(): void {
    const selected = this.store.getSelectedEntity();
    const selectedObject =
      selected === null ? undefined : this.binding.get(selected);
    if (!selectedObject || selectedObject !== this.helperObject) {
      this.syncToSelection();
      return;
    }

    this.updateHelper();
  }

  dispose(): void {
    this.unsubscribe();
    this.clearHelper();
  }

  private syncToSelection(): void {
    const selected = this.store.getSelectedEntity();
    const selectedObject =
      selected === null ? undefined : this.binding.get(selected);

    if (
      !selectedObject ||
      !computeRenderableLocalBounds(selectedObject, tempBox)
    ) {
      this.clearHelper();
      return;
    }

    if (selectedObject === this.helperObject && this.helper) {
      this.updateHelper();
      return;
    }

    this.clearHelper();
    this.helperObject = selectedObject;
    this.helper = createHelper();
    selectedObject.add(this.helper);
    this.updateHelper();
  }

  private updateHelper(): void {
    if (!this.helper || !this.helperObject) {
      return;
    }

    if (!computeRenderableLocalBounds(this.helperObject, tempBox)) {
      this.clearHelper();
      return;
    }

    tempBox.getCenter(tempCenter);
    tempBox.getSize(tempSize);
    this.helper.position.copy(tempCenter);
    this.helper.scale.set(
      Math.max(tempSize.x, 0.0001),
      Math.max(tempSize.y, 0.0001),
      Math.max(tempSize.z, 0.0001)
    );
    this.helper.visible = true;
  }

  private clearHelper(): void {
    if (this.helper) {
      disposeHelper(this.helper);
    }
    this.helper = null;
    this.helperObject = null;
  }
}
