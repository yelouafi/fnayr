import * as THREE from "three";
import type { ComponentRegistry } from "../engine/ecs/types";
import type { ThreeBinding } from "../engine/rendering/binding";
import { EDITOR_LAYER } from "../engine/rendering/constants";
import type { EditorStore } from "./EditorStore";

const tempBox = new THREE.Box3();

function hasRenderableBounds(object: THREE.Object3D): boolean {
  tempBox.setFromObject(object);
  return (
    !tempBox.isEmpty() &&
    Number.isFinite(tempBox.min.x) &&
    Number.isFinite(tempBox.min.y) &&
    Number.isFinite(tempBox.min.z) &&
    Number.isFinite(tempBox.max.x) &&
    Number.isFinite(tempBox.max.y) &&
    Number.isFinite(tempBox.max.z)
  );
}

function disposeHelper(helper: THREE.BoxHelper): void {
  helper.removeFromParent();
  helper.geometry.dispose();
  if (Array.isArray(helper.material)) {
    helper.material.forEach((material) => material.dispose());
  } else {
    helper.material.dispose();
  }
}

export class SelectionBounds<R extends ComponentRegistry> {
  private helper: THREE.BoxHelper | null = null;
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
    const selectedObject = selected === null ? undefined : this.binding.get(selected);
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
    const selectedObject = selected === null ? undefined : this.binding.get(selected);

    if (!selectedObject || !hasRenderableBounds(selectedObject)) {
      this.clearHelper();
      return;
    }

    if (selectedObject === this.helperObject && this.helper) {
      this.updateHelper();
      return;
    }

    this.clearHelper();
    this.helperObject = selectedObject;
    this.helper = new THREE.BoxHelper(selectedObject, 0xf2a93b);
    this.helper.userData.editorOnly = true;
    this.helper.userData.editorSelectionBounds = true;
    this.helper.raycast = () => {};
    this.helper.layers.set(EDITOR_LAYER);
    this.helper.renderOrder = 10_000;

    const material = this.helper.material;
    if (!Array.isArray(material)) {
      material.depthTest = false;
      material.depthWrite = false;
      material.transparent = true;
      material.opacity = 0.9;
    }

    this.binding.scene.add(this.helper);
    this.updateHelper();
  }

  private updateHelper(): void {
    if (!this.helper || !this.helperObject) {
      return;
    }

    if (!hasRenderableBounds(this.helperObject)) {
      this.clearHelper();
      return;
    }

    this.helper.update();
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
