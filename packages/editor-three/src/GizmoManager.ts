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
import { createSetComponentSnapshotCommand } from "@fnayr/editor-core";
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

function transformComponentType<R extends ComponentRegistry>(): ComponentType<R> {
  return TRANSFORM_3D as ComponentType<R>;
}

export class GizmoManager<R extends ComponentRegistry = ComponentRegistry> {
  private controls: TransformControls;
  private _attachedEntity: number | null = null;
  private _dragging = false;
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
        entity: number;
        transform: TransformSnapshot;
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
    const transform = this.getTransformComponent(entity);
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
      : this.hasTransformComponent(dragStart.entity)
        ? this.getTransformComponent(dragStart.entity)
        : null;
    if (!nextTransform) {
      return;
    }

    this.commandStack.execute(
      createSetComponentSnapshotCommand(
        this.world as EcsWorld<any>,
        dragStart.entity,
        TRANSFORM_3D,
        dragStart.transform,
        { exists: true, data: nextTransform },
        modeCommandLabel(dragStart.mode)
      )
    );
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
