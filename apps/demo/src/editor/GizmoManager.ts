import * as THREE from "three";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import type { ComponentData } from "../engine/ecs/types";
import type { EcsWorld } from "../engine/ecs/world";
import type { ThreeBinding } from "../engine/rendering/binding";
import type { EditorStore } from "./EditorStore";
import type { renderingRegistry } from "../engine/rendering/components";
import type { EditorCommandStack } from "./EditorCommandStack";
import { createSetComponentSnapshotCommand } from "./EditorCommandStack";
import { EDITOR_LAYER } from "../engine/rendering/constants";

type Registry = typeof renderingRegistry;
type Transform3DData = ComponentData<Registry, "Transform3D">;
type TransformSnapshot =
  | { exists: true; data: Transform3DData }
  | { exists: false };

function objectTransformData(object: THREE.Object3D): Transform3DData {
  const { position, quaternion, scale } = object;
  return {
    position: [position.x, position.y, position.z],
    rotation: [quaternion.x, quaternion.y, quaternion.z, quaternion.w],
    scale: [scale.x, scale.y, scale.z],
  };
}

function cloneTransformData(data: Transform3DData): Transform3DData {
  return {
    position: [...data.position],
    rotation: [...data.rotation],
    scale: [...data.scale],
  };
}

function modeCommandLabel(mode: string): string {
  switch (mode) {
    case "translate":
      return "Move Entity";
    case "rotate":
      return "Rotate Entity";
    case "scale":
      return "Scale Entity";
    default:
      return "Transform Entity";
  }
}

export class GizmoManager {
  private controls: TransformControls;
  private _attachedEntity: number | null = null;
  private _dragging = false;
  private dragStart:
    | {
        entity: number;
        transform: TransformSnapshot;
        mode: string;
      }
    | null = null;
  private unsubSelection: () => void;

  /** Called when dragging state changes — set by Viewport to suppress orbit. */
  onDraggingChanged: ((dragging: boolean) => void) | null = null;

  constructor(
    private world: EcsWorld<Registry>,
    private binding: ThreeBinding<Registry>,
    private store: EditorStore<Registry>,
    private commandStack: EditorCommandStack,
    camera: THREE.Camera,
    domElement: HTMLElement
  ) {
    this.controls = new TransformControls(camera, domElement);
    this.controls.setSize(0.75);
    this.controls.getRaycaster().layers.enable(EDITOR_LAYER);
    const helper = this.controls.getHelper();
    helper.userData.editorOnly = true;
    helper.traverse((child) => {
      child.userData.editorOnly = true;
      child.layers.set(EDITOR_LAYER);
    });
    binding.scene.add(helper);

    this.controls.addEventListener("dragging-changed", (event: any) => {
      const dragging = Boolean(event.value);
      if (dragging) {
        this.beginTransformDrag();
      } else {
        this.commitTransformDrag();
      }
      this._dragging = dragging;
      this.onDraggingChanged?.(this._dragging);
    });

    this.controls.addEventListener("objectChange", () => {
      if (this._attachedEntity == null) return;
      const obj = this.controls.object;
      if (!obj) return;
      const entity = this._attachedEntity;
      const transform = objectTransformData(obj);

      this.store.runWithoutDirty(() => {
        this.world.setComponent(entity, "Transform3D", transform);
      });
    });

    this.unsubSelection = store.subscribeSelection(() => {
      this.syncToSelection();
    });
    this.syncToSelection();
  }

  get dragging(): boolean {
    return this._dragging;
  }

  get attachedEntity(): number | null {
    return this._attachedEntity;
  }

  setMode(mode: "translate" | "rotate" | "scale"): void {
    this.controls.setMode(mode);
  }

  dispose(): void {
    this.unsubSelection();
    this.controls.detach();
    const helper = this.controls.getHelper();
    helper.removeFromParent();
    this.controls.dispose();
  }

  /** Re-check that the attached object is still valid. Call once per frame. */
  tick(): void {
    if (this._attachedEntity == null) {
      // An entity may be selected but not yet attached (e.g. async model load).
      if (this.store.getSelectedEntity() != null) {
        this.syncToSelection();
      }
      return;
    }
    const obj = this.binding.get(this._attachedEntity);
    if (obj && obj === this.controls.object) return;
    this.syncToSelection();
  }

  private syncToSelection(): void {
    const entity = this.store.getSelectedEntity();
    if (entity == null) {
      this.controls.detach();
      this._attachedEntity = null;
      return;
    }

    const obj = this.binding.get(entity);
    if (!obj) {
      this.controls.detach();
      this._attachedEntity = null;
      return;
    }

    this.controls.attach(obj);
    this._attachedEntity = entity;
  }

  private beginTransformDrag(): void {
    if (
      this._attachedEntity == null ||
      !this.world.isAlive(this._attachedEntity)
    ) {
      this.dragStart = null;
      return;
    }

    const entity = this._attachedEntity;
    const transform = this.world.getComponent(entity, "Transform3D");
    this.dragStart = {
      entity,
      transform: transform
        ? {
            exists: true,
            data: cloneTransformData(transform),
          }
        : { exists: false },
      mode: this.controls.getMode(),
    };
  }

  private commitTransformDrag(): void {
    const dragStart = this.dragStart;
    this.dragStart = null;

    if (!dragStart || !this.world.isAlive(dragStart.entity)) {
      return;
    }

    const object = this.binding.get(dragStart.entity);
    const nextTransform = object
      ? objectTransformData(object)
      : this.world.hasComponent(dragStart.entity, "Transform3D")
        ? this.world.getComponent(dragStart.entity, "Transform3D")
        : null;
    if (!nextTransform) {
      return;
    }

    this.commandStack.execute(
      createSetComponentSnapshotCommand(
        this.world,
        dragStart.entity,
        "Transform3D",
        dragStart.transform,
        { exists: true, data: nextTransform },
        modeCommandLabel(dragStart.mode)
      )
    );
  }
}
