import type {
  ComponentRegistry,
  ComponentType,
  EcsWorld,
  ResourceRegistry,
} from "@fnayr/ecs";
import {
  type EditorInspectorFocusTarget,
  type EditorToolStateValue,
  type EditorTransformMode,
  type EditorTransformSpace,
  EDITOR_INSPECTOR_FOCUS,
  EDITOR_HOVERED,
  EDITOR_SELECTED,
  EDITOR_TOOL_STATE,
  cloneEditorToolState,
  getDefaultEditorToolState,
  getEditorHoveredEntity,
  getEditorFocusedComponentType,
  getEditorInspectorFocus,
  getEditorInspectorFocusState,
  getEditorPrimarySelectedEntity,
  getEditorSelectedEntities,
  getEditorSelectionState,
  getEditorToolState,
  hasEditorComponentType,
  hasEditorResourceType,
  isEditorInspectable,
  isEditorSelectable,
  setEditorInspectorFocusState,
  setEditorSelectionState,
  setEditorToolState,
  shouldDirtyEditorComponent,
  shouldNotifyEntityListForComponent,
} from "./editor-state";

/**
 * Push-based store that bridges ECS world changes to React via useSyncExternalStore.
 */
export class EditorStore<
  R extends ComponentRegistry,
  Res extends ResourceRegistry = {},
> {
  private selectedEntity: number | null = null;
  private hoveredEntity: number | null = null;
  private inspectorFocusedComponent: EditorInspectorFocusTarget | null = null;
  private toolState: EditorToolStateValue = getDefaultEditorToolState();
  private selectedEntities: number[] = [];
  private selectedComponentType: string | null = null;
  private readonly hoverListeners = new Set<() => void>();
  private readonly inspectorFocusListeners = new Set<() => void>();
  private readonly toolStateListeners = new Set<() => void>();
  private readonly selectionListeners = new Set<() => void>();
  private readonly entityListeners = new Set<() => void>();
  private readonly sceneListeners = new Set<() => void>();
  private entityVersion = 0;
  private hoverVersion = 0;
  private inspectorFocusVersion = 0;
  private toolStateVersion = 0;
  private selectionVersion = 0;
  private sceneVersion = 0;
  private sceneId: string | null = null;
  private sceneName: string | null = null;
  private sceneDirty = false;
  private dirtySuppressionDepth = 0;
  private hoverMutationDepth = 0;
  private selectionMutationDepth = 0;
  private readonly unsubComponentChanged: () => void;
  private readonly unsubEntityDestroyed: () => void;

  constructor(private readonly world: EcsWorld<R, Res>) {
    this.unsubComponentChanged = world.onComponentChanged(
      (entity: number, type: string) => {
        if (type === EDITOR_HOVERED && this.hoverMutationDepth === 0) {
          this.syncHoverFromWorld();
          this.hoverVersion++;
          this.notifyHover();
        } else if (
          type === EDITOR_SELECTED &&
          this.selectionMutationDepth === 0
        ) {
          this.syncSelectionFromWorld();
          this.selectionVersion++;
          this.notifySelection();
        } else if (
          this.selectionMutationDepth === 0 &&
          this.selectedEntities.includes(entity)
        ) {
          this.selectionVersion++;
          this.notifySelection();
        }
        if (entity === this.hoveredEntity && type !== EDITOR_HOVERED) {
          this.hoverVersion++;
          this.notifyHover();
        }
        if (
          this.inspectorFocusedComponent?.entity === entity &&
          type !== EDITOR_SELECTED &&
          type !== EDITOR_HOVERED
        ) {
          const previous = this.inspectorFocusedComponent;
          const next = this.resolveInspectorFocus(previous);
          if (!sameInspectorFocus(previous, next)) {
            this.applyInspectorFocus(next);
          }
        }
        if (shouldNotifyEntityListForComponent(this.world.registry, type)) {
          this.entityVersion++;
          this.notifyEntities();
        }
        if (shouldDirtyEditorComponent(this.world.registry, type)) {
          this.markDirty();
        }
      }
    );

    this.unsubEntityDestroyed = world.onEntityDestroyed((entity: number) => {
      if (
        this.selectedEntities.includes(entity) ||
        entity === this.selectedEntity
      ) {
        const previousPrimary = this.selectedEntity;
        this.applySelection(
          this.selectedEntities.filter((selected) => selected !== entity),
          previousPrimary === entity ? null : this.selectedComponentType,
          previousPrimary === entity ? undefined : previousPrimary
        );
      }
      if (this.hoveredEntity === entity) {
        this.hoveredEntity = null;
        this.hoverVersion++;
        this.notifyHover();
      }
      if (this.inspectorFocusedComponent?.entity === entity) {
        this.applyInspectorFocus(null);
      }
      this.entityVersion++;
      this.notifyEntities();
      this.markDirty();
    });
  }

  getHoveredEntity(): number | null {
    this.syncHoverFromWorld();
    return this.hoveredEntity;
  }

  isEntityHovered(entity: number): boolean {
    this.syncHoverFromWorld();
    return this.hoveredEntity === entity;
  }

  setHoveredEntity(entity: number | null): void {
    this.applyHover(entity);
  }

  getInspectorFocusedComponent(): EditorInspectorFocusTarget | null {
    this.syncInspectorFocusFromWorld();
    return this.inspectorFocusedComponent;
  }

  focusInspectorComponent(entity: number, componentType: string): void {
    this.applyInspectorFocus({ entity, componentType });
  }

  clearInspectorFocusedComponent(): void {
    this.applyInspectorFocus(null);
  }

  getToolState(): EditorToolStateValue {
    this.syncToolStateFromWorld();
    return cloneEditorToolState(this.toolState);
  }

  setTransformMode(mode: EditorTransformMode): void {
    this.applyToolState({ ...this.getToolState(), mode });
  }

  setTransformSpace(space: EditorTransformSpace): void {
    this.applyToolState({ ...this.getToolState(), space });
  }

  toggleTransformSpace(): void {
    const current = this.getToolState();
    this.setTransformSpace(current.space === "world" ? "local" : "world");
  }

  setTransformSnap(mode: EditorTransformMode, value: number | null): void {
    const current = this.getToolState();
    const nextValue = typeof value === "number" && value > 0 ? value : null;
    this.applyToolState({
      ...current,
      snap: {
        ...current.snap,
        [mode]: nextValue,
      },
    });
  }

  getSelectedEntity(): number | null {
    this.syncSelectionFromWorld();
    return this.selectedEntity;
  }

  getSelectedEntities(): readonly number[] {
    this.syncSelectionFromWorld();
    return this.selectedEntities;
  }

  isEntitySelected(entity: number): boolean {
    this.syncSelectionFromWorld();
    return this.selectedEntities.includes(entity);
  }

  selectEntity(entity: number | null): void {
    if (
      entity === this.selectedEntity &&
      this.selectedEntities.length === (entity === null ? 0 : 1)
    ) {
      return;
    }
    this.applySelection(entity === null ? [] : [entity], null);
  }

  selectEntities(entities: readonly number[]): void {
    const next: number[] = [];
    const seen = new Set<number>();
    for (const entity of entities) {
      if (
        !this.world.isAlive(entity) ||
        !isEditorSelectable(this.world, entity) ||
        seen.has(entity)
      ) {
        continue;
      }
      seen.add(entity);
      next.push(entity);
    }

    const nextPrimary = next[next.length - 1] ?? null;
    if (
      this.selectedEntity === nextPrimary &&
      this.selectedEntities.length === next.length &&
      this.selectedEntities.every((entity, index) => entity === next[index])
    ) {
      return;
    }

    this.applySelection(next, null);
  }

  addEntityToSelection(entity: number): void {
    if (!this.world.isAlive(entity)) {
      return;
    }
    if (this.selectedEntities.includes(entity)) {
      if (this.selectedEntity === entity) {
        return;
      }
      this.applySelection(this.selectedEntities, null, entity);
      return;
    }
    this.applySelection([...this.selectedEntities, entity], null);
  }

  removeEntityFromSelection(entity: number): void {
    if (!this.selectedEntities.includes(entity)) {
      return;
    }
    this.applySelection(
      this.selectedEntities.filter((selected) => selected !== entity),
      null,
      this.selectedEntity === entity ? undefined : this.selectedEntity
    );
  }

  toggleEntitySelection(entity: number): void {
    if (this.selectedEntities.includes(entity)) {
      this.removeEntityFromSelection(entity);
    } else {
      this.addEntityToSelection(entity);
    }
  }

  focusEntityComponent(entity: number, componentType: string): void {
    if (!this.world.isAlive(entity)) {
      return;
    }
    this.applySelection([entity], componentType);
    this.applyInspectorFocus({ entity, componentType });
  }

  getSelectedComponentType(): string | null {
    this.syncSelectionFromWorld();
    return this.selectedComponentType;
  }

  clearSelectedComponentType(): void {
    if (this.selectedComponentType === null) {
      return;
    }
    this.applySelection(this.selectedEntities, null, this.selectedEntity);
  }

  getSelectionSnapshot = (): number => {
    return this.selectionVersion;
  };

  getHoverSnapshot = (): number => {
    return this.hoverVersion;
  };

  getInspectorFocusSnapshot = (): number => {
    return this.inspectorFocusVersion;
  };

  getToolStateSnapshot = (): number => {
    return this.toolStateVersion;
  };

  subscribeHover = (callback: () => void): (() => void) => {
    this.hoverListeners.add(callback);
    return () => {
      this.hoverListeners.delete(callback);
    };
  };

  subscribeInspectorFocus = (callback: () => void): (() => void) => {
    this.inspectorFocusListeners.add(callback);
    return () => {
      this.inspectorFocusListeners.delete(callback);
    };
  };

  subscribeToolState = (callback: () => void): (() => void) => {
    this.toolStateListeners.add(callback);
    return () => {
      this.toolStateListeners.delete(callback);
    };
  };

  subscribeSelection = (callback: () => void): (() => void) => {
    this.selectionListeners.add(callback);
    return () => {
      this.selectionListeners.delete(callback);
    };
  };

  getEntitySnapshot = (): number => {
    return this.entityVersion;
  };

  subscribeEntities = (callback: () => void): (() => void) => {
    this.entityListeners.add(callback);
    return () => {
      this.entityListeners.delete(callback);
    };
  };

  notifyEntitiesChanged(): void {
    this.entityVersion++;
    this.notifyEntities();
  }

  getSceneId(): string | null {
    return this.sceneId;
  }

  getSceneName(): string | null {
    return this.sceneName;
  }

  isSceneDirty(): boolean {
    return this.sceneDirty;
  }

  markDirty(): void {
    if (this.dirtySuppressionDepth > 0 || this.sceneDirty) {
      return;
    }
    this.sceneDirty = true;
    this.sceneVersion++;
    this.notifyScene();
  }

  markClean(): void {
    if (!this.sceneDirty) {
      return;
    }
    this.sceneDirty = false;
    this.sceneVersion++;
    this.notifyScene();
  }

  runWithoutDirty<T>(fn: () => T): T {
    this.dirtySuppressionDepth++;
    try {
      return fn();
    } finally {
      this.dirtySuppressionDepth--;
    }
  }

  private static LAST_SCENE_KEY = "editor-last-scene-id";

  setScene(id: string | null, name: string | null): void {
    this.sceneId = id;
    this.sceneName = name;
    this.sceneDirty = false;
    if (id) {
      localStorage.setItem(EditorStore.LAST_SCENE_KEY, id);
    } else {
      localStorage.removeItem(EditorStore.LAST_SCENE_KEY);
    }
    this.sceneVersion++;
    this.notifyScene();
  }

  setSceneName(name: string | null): void {
    if (this.sceneName === name) {
      return;
    }
    this.sceneName = name;
    this.sceneVersion++;
    this.notifyScene();
  }

  getLastSceneId(): string | null {
    return localStorage.getItem(EditorStore.LAST_SCENE_KEY);
  }

  clearLastSceneId(): void {
    localStorage.removeItem(EditorStore.LAST_SCENE_KEY);
  }

  getSceneSnapshot = (): number => {
    return this.sceneVersion;
  };

  subscribeScene = (callback: () => void): (() => void) => {
    this.sceneListeners.add(callback);
    return () => {
      this.sceneListeners.delete(callback);
    };
  };

  dispose(): void {
    this.unsubComponentChanged();
    this.unsubEntityDestroyed();
    this.hoverListeners.clear();
    this.inspectorFocusListeners.clear();
    this.toolStateListeners.clear();
    this.selectionListeners.clear();
    this.entityListeners.clear();
    this.sceneListeners.clear();
  }

  private notifyHover(): void {
    for (const listener of this.hoverListeners) {
      listener();
    }
  }

  private notifyInspectorFocus(): void {
    for (const listener of this.inspectorFocusListeners) {
      listener();
    }
  }

  private notifyToolState(): void {
    for (const listener of this.toolStateListeners) {
      listener();
    }
  }

  private notifySelection(): void {
    for (const listener of this.selectionListeners) {
      listener();
    }
  }

  private notifyEntities(): void {
    for (const listener of this.entityListeners) {
      listener();
    }
  }

  private notifyScene(): void {
    for (const listener of this.sceneListeners) {
      listener();
    }
  }

  private syncSelectionFromWorld(): void {
    const hasSelectionComponent = hasEditorComponentType(
      this.world,
      EDITOR_SELECTED
    );
    const selectionState = getEditorSelectionState(this.world);
    if (!hasSelectionComponent && !selectionState) {
      return;
    }
    const selectedEntities = getEditorSelectedEntities(this.world);
    const selectedEntity = selectionState
      ? getEditorPrimarySelectedEntity(this.world)
      : this.selectedEntity !== null &&
          selectedEntities.includes(this.selectedEntity)
        ? this.selectedEntity
        : (selectedEntities[selectedEntities.length - 1] ?? null);
    const selectedComponentType = selectionState
      ? getEditorFocusedComponentType(this.world)
      : this.selectedComponentType;
    const sameSelection =
      this.selectedEntity === selectedEntity &&
      this.selectedComponentType === selectedComponentType &&
      this.selectedEntities.length === selectedEntities.length &&
      this.selectedEntities.every(
        (entity, index) => entity === selectedEntities[index]
      );
    if (sameSelection) {
      return;
    }
    this.selectedEntities = selectedEntities;
    this.selectedEntity = selectedEntity;
    this.selectedComponentType = selectedComponentType;
  }

  private syncHoverFromWorld(): void {
    if (!hasEditorComponentType(this.world, EDITOR_HOVERED)) {
      return;
    }
    const hoveredEntity = getEditorHoveredEntity(this.world);
    if (this.hoveredEntity === hoveredEntity) {
      return;
    }
    this.hoveredEntity = hoveredEntity;
  }

  private syncInspectorFocusFromWorld(): void {
    if (!hasEditorResourceType(this.world, EDITOR_INSPECTOR_FOCUS)) {
      return;
    }
    const inspectorFocusedComponent = getEditorInspectorFocus(this.world);
    if (
      sameInspectorFocus(
        this.inspectorFocusedComponent,
        inspectorFocusedComponent
      )
    ) {
      return;
    }
    this.inspectorFocusedComponent = inspectorFocusedComponent;
  }

  private syncToolStateFromWorld(): void {
    if (!hasEditorResourceType(this.world, EDITOR_TOOL_STATE)) {
      return;
    }
    const toolState = getEditorToolState(this.world);
    if (sameToolState(this.toolState, toolState)) {
      return;
    }
    this.toolState = toolState;
  }

  private applyHover(entity: number | null): void {
    this.syncHoverFromWorld();
    const next =
      entity !== null &&
      this.world.isAlive(entity) &&
      isEditorInspectable(this.world, entity)
        ? entity
        : null;
    if (this.hoveredEntity === next) {
      return;
    }

    this.hoverMutationDepth++;
    try {
      if (hasEditorComponentType(this.world, EDITOR_HOVERED)) {
        const hoveredType = EDITOR_HOVERED as ComponentType<R>;
        for (const { entity: current } of this.world.query([
          hoveredType,
        ] as const)) {
          if (
            current !== next &&
            this.world.isAlive(current) &&
            this.world.hasComponent(current, hoveredType)
          ) {
            this.world.removeComponent(current, hoveredType);
          }
        }
        if (
          next !== null &&
          !this.world.hasComponent(next, hoveredType)
        ) {
          this.world.setComponent(next, hoveredType);
        }
      }
    } finally {
      this.hoverMutationDepth--;
    }

    this.hoveredEntity = next;
    this.hoverVersion++;
    this.notifyHover();
  }

  private applyInspectorFocus(
    focus: EditorInspectorFocusTarget | null
  ): void {
    const currentState = getEditorInspectorFocusState(this.world);
    const hasRawInspectorFocus =
      currentState !== null &&
      (currentState.entity !== undefined ||
        currentState.componentType !== undefined);
    this.syncInspectorFocusFromWorld();
    const next = this.resolveInspectorFocus(focus);
    if (
      sameInspectorFocus(this.inspectorFocusedComponent, next) &&
      !(next === null && hasRawInspectorFocus)
    ) {
      return;
    }

    setEditorInspectorFocusState(this.world, next ?? {});
    this.inspectorFocusedComponent = next;
    this.inspectorFocusVersion++;
    this.notifyInspectorFocus();
  }

  private applyToolState(next: EditorToolStateValue): void {
    this.syncToolStateFromWorld();
    if (sameToolState(this.toolState, next)) {
      return;
    }
    setEditorToolState(this.world, next);
    this.toolState = cloneEditorToolState(next);
    this.toolStateVersion++;
    this.notifyToolState();
  }

  private resolveInspectorFocus(
    focus: EditorInspectorFocusTarget | null
  ): EditorInspectorFocusTarget | null {
    return focus !== null &&
      this.world.isAlive(focus.entity) &&
      isEditorInspectable(this.world, focus.entity) &&
      hasEditorComponentType(this.world, focus.componentType) &&
      this.world.hasComponent(
        focus.entity,
        focus.componentType as ComponentType<R>
      )
      ? focus
      : null;
  }

  private applySelection(
    entities: readonly number[],
    focusedComponentType: string | null,
    primaryOverride?: number | null
  ): void {
    const next: number[] = [];
    const seen = new Set<number>();
    for (const entity of entities) {
      if (
        !this.world.isAlive(entity) ||
        !isEditorSelectable(this.world, entity) ||
        seen.has(entity)
      ) {
        continue;
      }
      seen.add(entity);
      next.push(entity);
    }

    const nextPrimary =
      primaryOverride === null
        ? null
        : primaryOverride !== undefined &&
            next.includes(primaryOverride) &&
            this.world.isAlive(primaryOverride)
          ? primaryOverride
          : (next[next.length - 1] ?? null);
    const nextFocusedComponentType = focusedComponentType;
    const unchanged =
      this.selectedEntity === nextPrimary &&
      this.selectedComponentType === nextFocusedComponentType &&
      this.selectedEntities.length === next.length &&
      this.selectedEntities.every((entity, index) => entity === next[index]);
    if (unchanged) {
      return;
    }

    const previous = this.selectedEntities;
    const nextSet = new Set(next);
    const previousSet = new Set(previous);
    this.selectionMutationDepth++;
    try {
      if (hasEditorComponentType(this.world, EDITOR_SELECTED)) {
        const selectedType = EDITOR_SELECTED as ComponentType<R>;
        for (const entity of previous) {
          if (
            !nextSet.has(entity) &&
            this.world.isAlive(entity) &&
            this.world.hasComponent(entity, selectedType)
          ) {
            this.world.removeComponent(entity, selectedType);
          }
        }
        for (const entity of next) {
          if (
            !previousSet.has(entity) ||
            !this.world.hasComponent(entity, selectedType)
          ) {
            this.world.setComponent(entity, selectedType);
          }
        }
      }
      setEditorSelectionState(this.world, {
        order: next,
        ...(nextPrimary !== null ? { primary: nextPrimary } : {}),
        ...(nextFocusedComponentType !== null
          ? { focusedComponentType: nextFocusedComponentType }
          : {}),
      });
    } finally {
      this.selectionMutationDepth--;
    }

    this.selectedEntity = nextPrimary;
    this.selectedEntities = next;
    this.selectedComponentType = nextFocusedComponentType;
    this.selectionVersion++;
    this.notifySelection();
    this.syncInspectorFocusFromWorld();
    if (
      this.inspectorFocusedComponent !== null &&
      this.inspectorFocusedComponent.entity !== nextPrimary
    ) {
      this.applyInspectorFocus(null);
    }
  }
}

function sameInspectorFocus(
  left: EditorInspectorFocusTarget | null,
  right: EditorInspectorFocusTarget | null
): boolean {
  return (
    left?.entity === right?.entity &&
    left?.componentType === right?.componentType
  );
}

function sameToolState(
  left: EditorToolStateValue,
  right: EditorToolStateValue
): boolean {
  return (
    left.mode === right.mode &&
    left.space === right.space &&
    left.snap.translate === right.snap.translate &&
    left.snap.rotate === right.snap.rotate &&
    left.snap.scale === right.snap.scale
  );
}
