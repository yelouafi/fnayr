import * as THREE from "three";
import type { ComponentRegistry, EcsWorld } from "@fnayr/ecs";
import type { RenderRuntime as ThreeBinding } from "@fnayr/three-engine";
import { EDITOR_LAYER } from "./editorConstants";
import {
  EDITOR_SELECTED,
  getEditorSelectedEntities,
  hasEditorComponentType,
  type EditorStore,
} from "@fnayr/editor-core";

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
  private helperMode: "local" | "world" | null = null;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly binding: ThreeBinding<R>,
    private readonly store: EditorStore<R>,
    private readonly world?: EcsWorld<R>
  ) {
    this.unsubscribe = store.subscribeSelection(() => this.syncToSelection());
    this.syncToSelection();
  }

  tick(): void {
    const selectedObjects = this.getSelectedObjects();
    if (selectedObjects.length !== 1) {
      this.syncToSelection();
      return;
    }
    const selectedObject = selectedObjects[0]!;
    if (
      selectedObject !== this.helperObject ||
      this.helperMode !== "local"
    ) {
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
    const selectedObjects = this.getSelectedObjects();

    if (selectedObjects.length === 0) {
      this.clearHelper();
      return;
    }

    if (selectedObjects.length > 1) {
      if (!this.computeAggregateWorldBounds(selectedObjects, tempBox)) {
        this.clearHelper();
        return;
      }

      if (this.helper && this.helperMode === "world") {
        this.updateWorldHelper(selectedObjects);
        return;
      }

      this.clearHelper();
      this.helperMode = "world";
      this.helper = createHelper();
      this.binding.scene.add(this.helper);
      this.updateWorldHelper(selectedObjects);
      return;
    }

    const selectedObject = selectedObjects[0]!;
    if (!computeRenderableLocalBounds(selectedObject, tempBox)) {
      this.clearHelper();
      return;
    }

    if (
      selectedObject === this.helperObject &&
      this.helper &&
      this.helperMode === "local"
    ) {
      this.updateHelper();
      return;
    }

    this.clearHelper();
    this.helperMode = "local";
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

  private updateWorldHelper(objects: readonly THREE.Object3D[]): void {
    if (!this.helper) {
      return;
    }

    if (!this.computeAggregateWorldBounds(objects, tempBox)) {
      this.clearHelper();
      return;
    }

    tempBox.getCenter(tempCenter);
    tempBox.getSize(tempSize);
    this.helper.position.copy(tempCenter);
    this.helper.quaternion.identity();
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
    this.helperMode = null;
  }

  private getSelectedObjects(): THREE.Object3D[] {
    const entities =
      this.world && hasEditorComponentType(this.world, EDITOR_SELECTED)
        ? getEditorSelectedEntities(this.world)
        : this.store.getSelectedEntities();
    return entities
      .map((entity) => this.binding.get(entity))
      .filter((object): object is THREE.Object3D => object != null);
  }

  private computeAggregateWorldBounds(
    objects: readonly THREE.Object3D[],
    target: THREE.Box3
  ): boolean {
    target.makeEmpty();
    for (const object of objects) {
      if (computeRenderableWorldBounds(object, tempLocalBox)) {
        target.union(tempLocalBox);
      }
    }
    return hasFiniteBox(target);
  }
}
