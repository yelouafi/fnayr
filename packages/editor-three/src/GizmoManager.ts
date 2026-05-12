import * as THREE from "three";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import type {
  ComponentRegistry,
  ComponentType,
  EcsWorld,
} from "@fnayr/ecs";
import type {
  RenderRuntime as ThreeBinding,
  Transform3DData,
} from "@fnayr/three-engine";
import type { EditorStore } from "@fnayr/editor-core";
import type { EditorCommandStack } from "@fnayr/editor-core";
import {
  EDITOR_SELECTED,
  cloneTransform3D,
  createSetComponentSnapshotCommand,
  createSetComponentSnapshotsCommand,
  getEditorPrimarySelectedEntity,
  getEditorTransformTargetEntities,
  hasEditorComponentType,
  isEditorTransformTarget,
} from "@fnayr/editor-core";
import { EDITOR_LAYER } from "./editorConstants";

const TRANSFORM_3D = "Transform3D";
export type TransformMode = "translate" | "rotate" | "scale";
export type TransformSpace = "world" | "local";
export type TransformSnapState = {
  translate: number | null;
  rotate: number | null;
  scale: number | null;
};
export type TransformToolState = {
  mode: TransformMode;
  space: TransformSpace;
  snap: TransformSnapState;
};
type TransformSnapshot =
  | { exists: true; data: Transform3DData }
  | { exists: false };
type TransformDragItem = {
  entity: number;
  transform: TransformSnapshot;
  worldMatrix: THREE.Matrix4;
};

const tempGroupCenter = new THREE.Vector3();
const tempGroupPosition = new THREE.Vector3();
const tempDeltaMatrix = new THREE.Matrix4();
const tempInverseMatrix = new THREE.Matrix4();
const tempLocalMatrix = new THREE.Matrix4();
const tempNextWorldMatrix = new THREE.Matrix4();
const tempPosition = new THREE.Vector3();
const tempQuaternion = new THREE.Quaternion();
const tempScale = new THREE.Vector3();

function objectTransformData(object: THREE.Object3D): Transform3DData {
  const { position, quaternion, scale } = object;
  return {
    position: [position.x, position.y, position.z],
    rotation: [quaternion.x, quaternion.y, quaternion.z, quaternion.w],
    scale: [scale.x, scale.y, scale.z],
  };
}

function modeCommandLabel(mode: string, count = 1): string {
  const noun = count === 1 ? "Entity" : "Entities";
  switch (mode) {
    case "translate":
      return `Move ${noun}`;
    case "rotate":
      return `Rotate ${noun}`;
    case "scale":
      return `Scale ${noun}`;
    default:
      return `Transform ${noun}`;
  }
}

function transformComponentType<R extends ComponentRegistry>(): ComponentType<R> {
  return TRANSFORM_3D as ComponentType<R>;
}

export class GizmoManager<R extends ComponentRegistry = ComponentRegistry> {
  private controls: TransformControls;
  private _attachedEntity: number | null = null;
  private _attachedEntities: number[] = [];
  private _dragging = false;
  private readonly groupPivot = new THREE.Object3D();
  private toolStateVersion = 0;
  private readonly toolStateListeners = new Set<() => void>();
  private toolState: TransformToolState = {
    mode: "translate",
    space: "world",
    snap: {
      translate: null,
      rotate: null,
      scale: null,
    },
  };
  private dragStart:
    | {
        items: TransformDragItem[];
        pivotWorldMatrix: THREE.Matrix4 | null;
        mode: string;
      }
    | null = null;
  private unsubSelection: () => void;

  /** Called when dragging state changes — set by Viewport to suppress orbit. */
  onDraggingChanged: ((dragging: boolean) => void) | null = null;

  constructor(
    private world: EcsWorld<R>,
    private binding: ThreeBinding<R>,
    private store: EditorStore<R>,
    private commandStack: EditorCommandStack<R>,
    camera: THREE.Camera,
    domElement: HTMLElement
  ) {
    this.controls = new TransformControls(camera, domElement);
    this.groupPivot.name = "FnayrEditorSelectionPivot";
    this.groupPivot.userData.editorOnly = true;
    this.groupPivot.visible = false;
    binding.scene.add(this.groupPivot);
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
      if (this._attachedEntities.length > 1) {
        this.applyGroupTransformPreview();
        return;
      }
      if (this._attachedEntity == null) return;
      const obj = this.controls.object;
      if (!obj) return;
      const entity = this._attachedEntity;
      const transform = objectTransformData(obj);

      this.store.runWithoutDirty(() => {
        this.setTransformComponent(entity, transform);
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

  get attachedEntities(): readonly number[] {
    return this._attachedEntities;
  }

  getToolState(): TransformToolState {
    return {
      mode: this.toolState.mode,
      space: this.toolState.space,
      snap: { ...this.toolState.snap },
    };
  }

  getSnapshot = (): number => {
    return this.toolStateVersion;
  };

  subscribe = (callback: () => void): (() => void) => {
    this.toolStateListeners.add(callback);
    return () => {
      this.toolStateListeners.delete(callback);
    };
  };

  setMode(mode: TransformMode): void {
    if (this.toolState.mode === mode) {
      return;
    }
    this.toolState = { ...this.toolState, mode };
    this.controls.setMode(mode);
    this.notifyToolState();
  }

  setSpace(space: TransformSpace): void {
    if (this.toolState.space === space) {
      return;
    }
    this.toolState = { ...this.toolState, space };
    this.controls.setSpace(space);
    this.notifyToolState();
  }

  toggleSpace(): void {
    this.setSpace(this.toolState.space === "world" ? "local" : "world");
  }

  setSnap(mode: TransformMode, value: number | null): void {
    const nextValue = typeof value === "number" && value > 0 ? value : null;
    if (this.toolState.snap[mode] === nextValue) {
      return;
    }
    this.toolState = {
      ...this.toolState,
      snap: {
        ...this.toolState.snap,
        [mode]: nextValue,
      },
    };
    this.applySnapSettings();
    this.notifyToolState();
  }

  dispose(): void {
    this.unsubSelection();
    this.toolStateListeners.clear();
    this.controls.detach();
    const helper = this.controls.getHelper();
    helper.removeFromParent();
    this.groupPivot.removeFromParent();
    this.controls.dispose();
  }

  /** Re-check that the attached object is still valid. Call once per frame. */
  tick(): void {
    if (this._attachedEntity == null) {
      // An entity may be selected but not yet attached (e.g. async model load).
      if (this.getSelectedTransformTargets().length > 0) {
        this.syncToSelection();
      }
      return;
    }
    if (this._dragging) {
      return;
    }
    if (this._attachedEntities.length > 1) {
      if (
        this._attachedEntities.some((entity) => !this.binding.get(entity)) ||
        !this.updateGroupPivot(this._attachedEntities)
      ) {
        this.syncToSelection();
      }
      return;
    }
    const obj = this.binding.get(this._attachedEntity);
    if (obj && obj === this.controls.object) return;
    this.syncToSelection();
  }

  private syncToSelection(): void {
    if (this._dragging) {
      return;
    }

    const entities = this.getSelectedTransformTargets().filter(
      (entity) => this.world.isAlive(entity) && this.binding.get(entity)
    );

    if (entities.length === 0) {
      this.controls.detach();
      this._attachedEntity = null;
      this._attachedEntities = [];
      return;
    }

    if (entities.length > 1) {
      if (!this.updateGroupPivot(entities)) {
        this.controls.detach();
        this._attachedEntity = null;
        this._attachedEntities = [];
        return;
      }
      this.controls.attach(this.groupPivot);
      this._attachedEntity = hasEditorComponentType(this.world, EDITOR_SELECTED)
        ? getEditorPrimarySelectedEntity(this.world)
        : this.store.getSelectedEntity();
      this._attachedEntities = entities;
      return;
    }

    const entity = entities[0]!;
    const obj = this.binding.get(entity);
    if (!obj) {
      this.controls.detach();
      this._attachedEntity = null;
      this._attachedEntities = [];
      return;
    }

    this.controls.attach(obj);
    this._attachedEntity = entity;
    this._attachedEntities = [entity];
  }

  private getSelectedTransformTargets(): number[] {
    if (hasEditorComponentType(this.world, EDITOR_SELECTED)) {
      return getEditorTransformTargetEntities(this.world);
    }
    return this.store
      .getSelectedEntities()
      .filter((entity) => isEditorTransformTarget(this.world, entity));
  }

  private beginTransformDrag(): void {
    const items = this._attachedEntities
      .filter((entity) => this.world.isAlive(entity))
      .map((entity) => {
        const object = this.binding.get(entity);
        if (!object) {
          return null;
        }
        object.updateWorldMatrix(true, true);
        const transform = this.getTransformComponent(entity);
        return {
          entity,
          transform: transform
            ? {
                exists: true,
                data: cloneTransform3D(transform) as Transform3DData,
              }
            : { exists: false },
          worldMatrix: object.matrixWorld.clone(),
        } satisfies TransformDragItem;
      })
      .filter((item): item is TransformDragItem => item !== null);

    if (items.length === 0) {
      this.dragStart = null;
      return;
    }

    if (items.length > 1) {
      this.groupPivot.updateWorldMatrix(true, false);
    }
    this.dragStart = {
      items,
      pivotWorldMatrix:
        items.length > 1 ? this.groupPivot.matrixWorld.clone() : null,
      mode: this.controls.getMode(),
    };
  }

  private commitTransformDrag(): void {
    const dragStart = this.dragStart;
    this.dragStart = null;

    if (!dragStart) {
      return;
    }

    const edits = dragStart.items
      .map((item) => {
        if (!this.world.isAlive(item.entity)) {
          return null;
        }
        const object = this.binding.get(item.entity);
        const nextTransform = object
          ? objectTransformData(object)
          : this.hasTransformComponent(item.entity)
            ? this.getTransformComponent(item.entity)
            : null;
        if (!nextTransform) {
          return null;
        }
        return {
          entity: item.entity,
          type: TRANSFORM_3D,
          previous: item.transform,
          next: { exists: true, data: nextTransform } as const,
        };
      })
      .filter((edit): edit is NonNullable<typeof edit> => edit !== null);

    if (edits.length === 0) {
      return;
    }

    const label = modeCommandLabel(dragStart.mode, edits.length);
    this.commandStack.execute(
      edits.length === 1
        ? createSetComponentSnapshotCommand(
            this.world as EcsWorld<any>,
            edits[0]!.entity,
            TRANSFORM_3D,
            edits[0]!.previous,
            edits[0]!.next,
            label
          )
        : createSetComponentSnapshotsCommand(
            this.world as EcsWorld<any>,
            edits,
            label
          )
    );
  }

  private updateGroupPivot(entities: readonly number[]): boolean {
    tempGroupCenter.set(0, 0, 0);
    let count = 0;
    for (const entity of entities) {
      const object = this.binding.get(entity);
      if (!object) {
        continue;
      }
      object.updateWorldMatrix(true, false);
      tempGroupPosition.setFromMatrixPosition(object.matrixWorld);
      tempGroupCenter.add(tempGroupPosition);
      count++;
    }
    if (count === 0) {
      return false;
    }
    tempGroupCenter.multiplyScalar(1 / count);
    this.groupPivot.position.copy(tempGroupCenter);
    this.groupPivot.quaternion.identity();
    this.groupPivot.scale.set(1, 1, 1);
    this.groupPivot.updateMatrixWorld(true);
    return true;
  }

  private applyGroupTransformPreview(): void {
    const dragStart = this.dragStart;
    if (!dragStart || !dragStart.pivotWorldMatrix) {
      return;
    }

    this.groupPivot.updateWorldMatrix(true, false);
    tempDeltaMatrix.multiplyMatrices(
      this.groupPivot.matrixWorld,
      tempInverseMatrix.copy(dragStart.pivotWorldMatrix).invert()
    );

    this.store.runWithoutDirty(() => {
      for (const item of dragStart.items) {
        if (!this.world.isAlive(item.entity)) {
          continue;
        }
        const object = this.binding.get(item.entity);
        if (!object) {
          continue;
        }

        tempNextWorldMatrix.multiplyMatrices(
          tempDeltaMatrix,
          item.worldMatrix
        );

        if (object.parent) {
          object.parent.updateWorldMatrix(true, false);
          tempLocalMatrix.multiplyMatrices(
            tempInverseMatrix.copy(object.parent.matrixWorld).invert(),
            tempNextWorldMatrix
          );
        } else {
          tempLocalMatrix.copy(tempNextWorldMatrix);
        }

        tempLocalMatrix.decompose(tempPosition, tempQuaternion, tempScale);
        object.position.copy(tempPosition);
        object.quaternion.copy(tempQuaternion);
        object.scale.copy(tempScale);
        object.updateMatrixWorld(true);
        this.setTransformComponent(item.entity, objectTransformData(object));
      }
    });
  }

  private getTransformComponent(entity: number): Transform3DData | undefined {
    return this.world.getComponent(
      entity,
      transformComponentType<R>()
    ) as Transform3DData | undefined;
  }

  private hasTransformComponent(entity: number): boolean {
    return this.world.hasComponent(entity, transformComponentType<R>());
  }

  private setTransformComponent(
    entity: number,
    transform: Transform3DData
  ): void {
    this.world.setComponent(
      entity,
      transformComponentType<R>(),
      transform as never
    );
  }

  private applySnapSettings(): void {
    this.controls.setTranslationSnap(this.toolState.snap.translate);
    this.controls.setRotationSnap(
      this.toolState.snap.rotate === null
        ? null
        : THREE.MathUtils.degToRad(this.toolState.snap.rotate)
    );
    this.controls.setScaleSnap(this.toolState.snap.scale);
  }

  private notifyToolState(): void {
    this.toolStateVersion++;
    for (const listener of this.toolStateListeners) {
      listener();
    }
  }
}
