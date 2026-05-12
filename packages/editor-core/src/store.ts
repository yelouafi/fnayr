import type {
  ComponentRegistry,
  ComponentType,
  EcsWorld,
  ResourceRegistry,
} from "@fnayr/ecs";
import {
  type EditorAssetInspectionTarget,
  type EditorAssetBrowserStateValue,
  type EditorDragIntentTarget,
  type EditorDragIntentValue,
  type EditorInspectionTargetValue,
  type EditorInspectorPanelStateValue,
  type EditorInspectorFocusTarget,
  type EditorToolStateValue,
  type EditorTransformMode,
  type EditorTransformSpace,
  cloneEditorAssetBrowserState,
  cloneEditorInspectorPanelState,
  EDITOR_ASSET_BROWSER,
  EDITOR_INSPECTION_TARGET,
  EDITOR_INSPECTOR_FOCUS,
  EDITOR_INSPECTOR_PANELS,
  EDITOR_DRAG_INTENT,
  EDITOR_HOVERED,
  EDITOR_SELECTED,
  EDITOR_SELECTION,
  EDITOR_TOOL_STATE,
  getDefaultEditorAssetBrowserState,
  getDefaultEditorInspectorPanelState,
  getEditorAssetBrowserState,
  cloneEditorDragIntent,
  cloneEditorInspectionTarget,
  cloneEditorToolState,
  getEditorDragIntent,
  getEditorDragIntentState,
  getDefaultEditorToolState,
  getEditorInspectionTarget,
  getEditorInspectionTargetState,
  getEditorHoveredEntity,
  getEditorInspectorFocus,
  getEditorInspectorFocusState,
  getEditorInspectorPanelState,
  getEditorPrimarySelectedEntity,
  getEditorSelectedEntities,
  getEditorSelectionState,
  getEditorToolState,
  hasEditorComponentType,
  hasEditorResourceType,
  isEditorInspectable,
  isEditorSelectable,
  normalizeEditorDragIntent,
  setEditorAssetBrowserState,
  setEditorDragIntent,
  setEditorInspectionTarget,
  setEditorInspectorFocusState,
  setEditorInspectorPanelState,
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
  private inspectorPanelState: EditorInspectorPanelStateValue =
    getDefaultEditorInspectorPanelState();
  private inspectionTarget: EditorInspectionTargetValue | null = null;
  private dragIntent: EditorDragIntentValue | null = null;
  private toolState: EditorToolStateValue = getDefaultEditorToolState();
  private assetBrowserState: EditorAssetBrowserStateValue =
    getDefaultEditorAssetBrowserState();
  private selectedEntities: number[] = [];
  private readonly hoverListeners = new Set<() => void>();
  private readonly inspectorFocusListeners = new Set<() => void>();
  private readonly inspectorPanelListeners = new Set<() => void>();
  private readonly inspectionTargetListeners = new Set<() => void>();
  private readonly dragIntentListeners = new Set<() => void>();
  private readonly toolStateListeners = new Set<() => void>();
  private readonly assetBrowserListeners = new Set<() => void>();
  private readonly selectionListeners = new Set<() => void>();
  private readonly entityListeners = new Set<() => void>();
  private readonly sceneListeners = new Set<() => void>();
  private entityVersion = 0;
  private hoverVersion = 0;
  private inspectorFocusVersion = 0;
  private inspectorPanelVersion = 0;
  private inspectionTargetVersion = 0;
  private dragIntentVersion = 0;
  private toolStateVersion = 0;
  private assetBrowserVersion = 0;
  private selectionVersion = 0;
  private sceneVersion = 0;
  private sceneId: string | null = null;
  private sceneName: string | null = null;
  private sceneDirty = false;
  private dirtySuppressionDepth = 0;
  private hoverMutationDepth = 0;
  private selectionMutationDepth = 0;
  private readonly unsubComponentChanged: () => void;
  private readonly unsubResourceChanged: () => void;
  private readonly unsubEntityDestroyed: () => void;
  private editorResourceMutationDepth = 0;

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
        if (
          this.inspectionTarget?.kind === "entity" &&
          this.inspectionTarget.entity === entity &&
          type !== EDITOR_SELECTED &&
          type !== EDITOR_HOVERED
        ) {
          const previous = this.inspectionTarget;
          const next = this.resolveInspectionTarget(previous);
          if (!sameInspectionTarget(previous, next)) {
            this.applyInspectionTarget(next);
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

    this.unsubResourceChanged = world.onResourceChanged((type: string) => {
      if (this.editorResourceMutationDepth > 0) {
        return;
      }
      this.handleResourceChanged(type);
    });

    this.unsubEntityDestroyed = world.onEntityDestroyed((entity: number) => {
      if (
        this.selectedEntities.includes(entity) ||
        entity === this.selectedEntity
      ) {
        const previousPrimary = this.selectedEntity;
        this.applySelection(
          this.selectedEntities.filter((selected) => selected !== entity),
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
      if (
        this.inspectionTarget?.kind === "entity" &&
        this.inspectionTarget.entity === entity
      ) {
        this.applyInspectionTarget(null);
      }
      if (this.dragIntent !== null) {
        const next = this.resolveDragIntent(this.dragIntent);
        if (!sameDragIntent(this.dragIntent, next)) {
          this.applyDragIntent(next);
        }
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

  getInspectorPanelState(): EditorInspectorPanelStateValue {
    this.syncInspectorPanelStateFromWorld();
    return cloneEditorInspectorPanelState(this.inspectorPanelState);
  }

  isInspectorComponentExpanded(componentType: string): boolean {
    return this.getInspectorPanelState().expandedComponentTypes.includes(
      componentType
    );
  }

  setInspectorComponentExpanded(
    componentType: string,
    expanded: boolean
  ): void {
    const current = this.getInspectorPanelState();
    const expandedComponentTypes = new Set(current.expandedComponentTypes);
    if (expanded) {
      expandedComponentTypes.add(componentType);
    } else {
      expandedComponentTypes.delete(componentType);
    }
    this.applyInspectorPanelState({
      expandedComponentTypes: [...expandedComponentTypes],
    });
  }

  getInspectionTarget(): EditorInspectionTargetValue | null {
    this.syncInspectionTargetFromWorld();
    return this.inspectionTarget === null
      ? null
      : cloneEditorInspectionTarget(this.inspectionTarget);
  }

  getInspectedAsset(): EditorAssetInspectionTarget | null {
    this.syncInspectionTargetFromWorld();
    return this.inspectionTarget?.kind === "file" ||
      this.inspectionTarget?.kind === "folder" ||
      this.inspectionTarget?.kind === "subasset"
      ? (cloneEditorInspectionTarget(
          this.inspectionTarget
        ) as EditorAssetInspectionTarget)
      : null;
  }

  inspectAsset(asset: EditorAssetInspectionTarget): void {
    this.applyInspectionTarget(asset);
  }

  inspectEntity(entity: number): void {
    this.applyInspectionTarget({ kind: "entity", entity });
  }

  clearInspectionTarget(): void {
    this.applyInspectionTarget(null);
  }

  clearAssetInspection(): void {
    const current = this.getInspectionTarget();
    if (
      current?.kind !== "file" &&
      current?.kind !== "folder" &&
      current?.kind !== "subasset"
    ) {
      return;
    }
    this.syncSelectionFromWorld();
    this.applyInspectionTarget(
      this.selectedEntity !== null
        ? { kind: "entity", entity: this.selectedEntity }
        : null
    );
  }

  getDragIntent(): EditorDragIntentValue | null {
    this.syncDragIntentFromWorld();
    return this.dragIntent === null
      ? null
      : cloneEditorDragIntent(this.dragIntent);
  }

  beginDragIntent(intent: EditorDragIntentValue): void {
    this.applyDragIntent(intent);
  }

  setDragIntentTarget(target: EditorDragIntentTarget | null): void {
    const current = this.getDragIntent();
    if (current === null) {
      return;
    }
    this.applyDragIntent(
      target === null
        ? { ...current, target: undefined }
        : { ...current, target }
    );
  }

  clearDragIntentTarget(): void {
    this.setDragIntentTarget(null);
  }

  clearDragIntent(): void {
    this.applyDragIntent(null);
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

  getAssetBrowserState(): EditorAssetBrowserStateValue {
    this.syncAssetBrowserStateFromWorld();
    return cloneEditorAssetBrowserState(this.assetBrowserState);
  }

  getAssetBrowserCurrentFolderPath(): string {
    return this.getAssetBrowserState().currentFolderPath;
  }

  setAssetBrowserCurrentFolderPath(path: string): void {
    this.applyAssetBrowserState({ currentFolderPath: path });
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
      this.applyInspectionTargetForSelection(entity);
      return;
    }
    this.applySelection(entity === null ? [] : [entity]);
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
      this.applyInspectionTargetForSelection(nextPrimary);
      return;
    }

    this.applySelection(next);
  }

  addEntityToSelection(entity: number): void {
    if (!this.world.isAlive(entity)) {
      return;
    }
    if (this.selectedEntities.includes(entity)) {
      if (this.selectedEntity === entity) {
        this.applyInspectionTargetForSelection(entity);
        return;
      }
      this.applySelection(this.selectedEntities, entity);
      return;
    }
    this.applySelection([...this.selectedEntities, entity]);
  }

  removeEntityFromSelection(entity: number): void {
    if (!this.selectedEntities.includes(entity)) {
      return;
    }
    this.applySelection(
      this.selectedEntities.filter((selected) => selected !== entity),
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

  inspectEntityComponent(entity: number, componentType: string): void {
    if (!this.world.isAlive(entity)) {
      return;
    }
    this.applySelection([entity]);
    this.applyInspectionTargetForSelection(entity);
    this.applyInspectorFocus({ entity, componentType });
  }

  focusEntityComponent(entity: number, componentType: string): void {
    this.inspectEntityComponent(entity, componentType);
  }

  getSelectedComponentType(): string | null {
    this.syncSelectionFromWorld();
    this.syncInspectorFocusFromWorld();
    return this.inspectorFocusedComponent?.entity === this.selectedEntity
      ? this.inspectorFocusedComponent.componentType
      : null;
  }

  clearSelectedComponentType(): void {
    this.clearInspectorFocusedComponent();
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

  getInspectorPanelSnapshot = (): number => {
    return this.inspectorPanelVersion;
  };

  getInspectionTargetSnapshot = (): number => {
    return this.inspectionTargetVersion;
  };

  getDragIntentSnapshot = (): number => {
    return this.dragIntentVersion;
  };

  getToolStateSnapshot = (): number => {
    return this.toolStateVersion;
  };

  getAssetBrowserSnapshot = (): number => {
    return this.assetBrowserVersion;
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

  subscribeInspectorPanels = (callback: () => void): (() => void) => {
    this.inspectorPanelListeners.add(callback);
    return () => {
      this.inspectorPanelListeners.delete(callback);
    };
  };

  subscribeInspectionTarget = (callback: () => void): (() => void) => {
    this.inspectionTargetListeners.add(callback);
    return () => {
      this.inspectionTargetListeners.delete(callback);
    };
  };

  subscribeDragIntent = (callback: () => void): (() => void) => {
    this.dragIntentListeners.add(callback);
    return () => {
      this.dragIntentListeners.delete(callback);
    };
  };

  subscribeToolState = (callback: () => void): (() => void) => {
    this.toolStateListeners.add(callback);
    return () => {
      this.toolStateListeners.delete(callback);
    };
  };

  subscribeAssetBrowser = (callback: () => void): (() => void) => {
    this.assetBrowserListeners.add(callback);
    return () => {
      this.assetBrowserListeners.delete(callback);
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
    this.unsubResourceChanged();
    this.unsubEntityDestroyed();
    this.hoverListeners.clear();
    this.inspectorFocusListeners.clear();
    this.inspectorPanelListeners.clear();
    this.inspectionTargetListeners.clear();
    this.dragIntentListeners.clear();
    this.toolStateListeners.clear();
    this.assetBrowserListeners.clear();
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

  private notifyInspectorPanels(): void {
    for (const listener of this.inspectorPanelListeners) {
      listener();
    }
  }

  private notifyInspectionTarget(): void {
    for (const listener of this.inspectionTargetListeners) {
      listener();
    }
  }

  private notifyDragIntent(): void {
    for (const listener of this.dragIntentListeners) {
      listener();
    }
  }

  private notifyToolState(): void {
    for (const listener of this.toolStateListeners) {
      listener();
    }
  }

  private notifyAssetBrowser(): void {
    for (const listener of this.assetBrowserListeners) {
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

  private handleResourceChanged(type: string): void {
    if (type === EDITOR_SELECTION) {
      this.handleSelectionResourceChanged();
    } else if (type === EDITOR_INSPECTOR_FOCUS) {
      this.handleInspectorFocusResourceChanged();
    } else if (type === EDITOR_INSPECTOR_PANELS) {
      this.handleInspectorPanelsResourceChanged();
    } else if (type === EDITOR_INSPECTION_TARGET) {
      this.handleInspectionTargetResourceChanged();
    } else if (type === EDITOR_DRAG_INTENT) {
      this.handleDragIntentResourceChanged();
    } else if (type === EDITOR_TOOL_STATE) {
      this.handleToolStateResourceChanged();
    } else if (type === EDITOR_ASSET_BROWSER) {
      this.handleAssetBrowserResourceChanged();
    }
  }

  private handleSelectionResourceChanged(): void {
    const previousPrimary = this.selectedEntity;
    const previous = [...this.selectedEntities];
    this.syncSelectionFromWorld();
    if (
      previousPrimary === this.selectedEntity &&
      previous.length === this.selectedEntities.length &&
      previous.every((entity, index) => entity === this.selectedEntities[index])
    ) {
      return;
    }

    this.selectionVersion++;
    this.notifySelection();
    this.syncInspectorFocusFromWorld();
    if (
      this.inspectorFocusedComponent !== null &&
      this.inspectorFocusedComponent.entity !== this.selectedEntity
    ) {
      this.applyInspectorFocus(null);
    }
    this.applyInspectionTargetForSelection(this.selectedEntity);
  }

  private handleInspectorFocusResourceChanged(): void {
    const previous = this.inspectorFocusedComponent;
    this.syncInspectorFocusFromWorld();
    if (sameInspectorFocus(previous, this.inspectorFocusedComponent)) {
      return;
    }
    this.inspectorFocusVersion++;
    this.notifyInspectorFocus();
  }

  private handleInspectorPanelsResourceChanged(): void {
    const previous = this.inspectorPanelState;
    this.syncInspectorPanelStateFromWorld();
    if (sameInspectorPanelState(previous, this.inspectorPanelState)) {
      return;
    }
    this.inspectorPanelVersion++;
    this.notifyInspectorPanels();
  }

  private handleInspectionTargetResourceChanged(): void {
    const previous = this.inspectionTarget;
    this.syncInspectionTargetFromWorld();
    if (sameInspectionTarget(previous, this.inspectionTarget)) {
      return;
    }
    this.inspectionTargetVersion++;
    this.notifyInspectionTarget();
  }

  private handleDragIntentResourceChanged(): void {
    const previous = this.dragIntent;
    this.syncDragIntentFromWorld();
    if (sameDragIntent(previous, this.dragIntent)) {
      return;
    }
    this.dragIntentVersion++;
    this.notifyDragIntent();
  }

  private handleToolStateResourceChanged(): void {
    const previous = this.toolState;
    this.syncToolStateFromWorld();
    if (sameToolState(previous, this.toolState)) {
      return;
    }
    this.toolStateVersion++;
    this.notifyToolState();
  }

  private handleAssetBrowserResourceChanged(): void {
    const previous = this.assetBrowserState;
    this.syncAssetBrowserStateFromWorld();
    if (sameAssetBrowserState(previous, this.assetBrowserState)) {
      return;
    }
    this.assetBrowserVersion++;
    this.notifyAssetBrowser();
  }

  private writeEditorResource(write: () => void): void {
    this.editorResourceMutationDepth++;
    try {
      write();
    } finally {
      this.editorResourceMutationDepth--;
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
    const sameSelection =
      this.selectedEntity === selectedEntity &&
      this.selectedEntities.length === selectedEntities.length &&
      this.selectedEntities.every(
        (entity, index) => entity === selectedEntities[index]
      );
    if (sameSelection) {
      return;
    }
    this.selectedEntities = selectedEntities;
    this.selectedEntity = selectedEntity;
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

  private syncInspectorPanelStateFromWorld(): void {
    if (!hasEditorResourceType(this.world, EDITOR_INSPECTOR_PANELS)) {
      return;
    }
    const inspectorPanelState = getEditorInspectorPanelState(this.world);
    if (sameInspectorPanelState(this.inspectorPanelState, inspectorPanelState)) {
      return;
    }
    this.inspectorPanelState = inspectorPanelState;
  }

  private syncInspectionTargetFromWorld(): void {
    if (!hasEditorResourceType(this.world, EDITOR_INSPECTION_TARGET)) {
      return;
    }
    const inspectionTarget = getEditorInspectionTarget(this.world);
    if (sameInspectionTarget(this.inspectionTarget, inspectionTarget)) {
      return;
    }
    this.inspectionTarget =
      inspectionTarget === null
        ? null
        : cloneEditorInspectionTarget(inspectionTarget);
  }

  private syncDragIntentFromWorld(): void {
    if (!hasEditorResourceType(this.world, EDITOR_DRAG_INTENT)) {
      return;
    }
    const dragIntent = getEditorDragIntent(this.world);
    if (sameDragIntent(this.dragIntent, dragIntent)) {
      return;
    }
    this.dragIntent =
      dragIntent === null ? null : cloneEditorDragIntent(dragIntent);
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

  private syncAssetBrowserStateFromWorld(): void {
    if (!hasEditorResourceType(this.world, EDITOR_ASSET_BROWSER)) {
      return;
    }
    const assetBrowserState = getEditorAssetBrowserState(this.world);
    if (sameAssetBrowserState(this.assetBrowserState, assetBrowserState)) {
      return;
    }
    this.assetBrowserState = assetBrowserState;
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

    this.writeEditorResource(() => {
      setEditorInspectorFocusState(this.world, next ?? {});
    });
    this.inspectorFocusedComponent = next;
    this.inspectorFocusVersion++;
    this.notifyInspectorFocus();
  }

  private applyInspectorPanelState(
    next: EditorInspectorPanelStateValue
  ): void {
    this.syncInspectorPanelStateFromWorld();
    if (sameInspectorPanelState(this.inspectorPanelState, next)) {
      return;
    }
    this.writeEditorResource(() => {
      setEditorInspectorPanelState(this.world, next);
    });
    this.inspectorPanelState = cloneEditorInspectorPanelState(next);
    this.inspectorPanelVersion++;
    this.notifyInspectorPanels();
  }

  private applyInspectionTarget(
    target: EditorInspectionTargetValue | null
  ): void {
    const currentState = getEditorInspectionTargetState(this.world);
    const hasRawInspectionTarget =
      currentState !== null && currentState.kind !== undefined;
    this.syncInspectionTargetFromWorld();
    const next = this.resolveInspectionTarget(target);
    if (
      sameInspectionTarget(this.inspectionTarget, next) &&
      !(next === null && hasRawInspectionTarget)
    ) {
      return;
    }

    this.writeEditorResource(() => {
      setEditorInspectionTarget(this.world, next);
    });
    this.inspectionTarget =
      next === null ? null : cloneEditorInspectionTarget(next);
    this.inspectionTargetVersion++;
    this.notifyInspectionTarget();
  }

  private applyDragIntent(intent: EditorDragIntentValue | null): void {
    const currentState = getEditorDragIntentState(this.world);
    const hasRawDragIntent =
      currentState !== null && currentState.kind !== undefined;
    this.syncDragIntentFromWorld();
    const next = this.resolveDragIntent(intent);
    if (
      sameDragIntent(this.dragIntent, next) &&
      !(next === null && hasRawDragIntent)
    ) {
      return;
    }

    this.writeEditorResource(() => {
      setEditorDragIntent(this.world, next);
    });
    this.dragIntent = next === null ? null : cloneEditorDragIntent(next);
    this.dragIntentVersion++;
    this.notifyDragIntent();
  }

  private applyToolState(next: EditorToolStateValue): void {
    this.syncToolStateFromWorld();
    if (sameToolState(this.toolState, next)) {
      return;
    }
    this.writeEditorResource(() => {
      setEditorToolState(this.world, next);
    });
    this.toolState = cloneEditorToolState(next);
    this.toolStateVersion++;
    this.notifyToolState();
  }

  private applyAssetBrowserState(next: EditorAssetBrowserStateValue): void {
    this.syncAssetBrowserStateFromWorld();
    if (sameAssetBrowserState(this.assetBrowserState, next)) {
      return;
    }
    this.writeEditorResource(() => {
      setEditorAssetBrowserState(this.world, next);
    });
    this.assetBrowserState = cloneEditorAssetBrowserState(next);
    this.assetBrowserVersion++;
    this.notifyAssetBrowser();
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

  private resolveInspectionTarget(
    target: EditorInspectionTargetValue | null
  ): EditorInspectionTargetValue | null {
    if (target === null) {
      return null;
    }
    if (target.kind !== "entity") {
      return cloneEditorInspectionTarget(target);
    }
    return this.world.isAlive(target.entity) &&
      isEditorInspectable(this.world, target.entity)
      ? target
      : null;
  }

  private resolveDragIntent(
    intent: EditorDragIntentValue | null
  ): EditorDragIntentValue | null {
    return normalizeEditorDragIntent(this.world, intent);
  }

  private applySelection(
    entities: readonly number[],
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
    const unchanged =
      this.selectedEntity === nextPrimary &&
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
      this.writeEditorResource(() => {
        setEditorSelectionState(this.world, {
          order: next,
          ...(nextPrimary !== null ? { primary: nextPrimary } : {}),
        });
      });
    } finally {
      this.selectionMutationDepth--;
    }

    this.selectedEntity = nextPrimary;
    this.selectedEntities = next;
    this.selectionVersion++;
    this.notifySelection();
    this.syncInspectorFocusFromWorld();
    if (
      this.inspectorFocusedComponent !== null &&
      this.inspectorFocusedComponent.entity !== nextPrimary
    ) {
      this.applyInspectorFocus(null);
    }
    this.applyInspectionTargetForSelection(nextPrimary);
  }

  private applyInspectionTargetForSelection(primary: number | null): void {
    const currentInspectionTarget = this.getInspectionTarget();
    if (primary !== null) {
      this.applyInspectionTarget({ kind: "entity", entity: primary });
    } else if (currentInspectionTarget?.kind === "entity") {
      this.applyInspectionTarget(null);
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

function sameInspectorPanelState(
  left: EditorInspectorPanelStateValue,
  right: EditorInspectorPanelStateValue
): boolean {
  return (
    left.expandedComponentTypes.length ===
      right.expandedComponentTypes.length &&
    left.expandedComponentTypes.every(
      (componentType, index) =>
        componentType === right.expandedComponentTypes[index]
    )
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

function sameAssetBrowserState(
  left: EditorAssetBrowserStateValue,
  right: EditorAssetBrowserStateValue
): boolean {
  return left.currentFolderPath === right.currentFolderPath;
}

function sameInspectionTarget(
  left: EditorInspectionTargetValue | null,
  right: EditorInspectionTargetValue | null
): boolean {
  if (left === null || right === null) {
    return left === right;
  }
  if (left.kind !== right.kind) {
    return false;
  }
  if (left.kind === "entity" && right.kind === "entity") {
    return left.entity === right.entity;
  }
  if (left.kind === "file" && right.kind === "file") {
    return (
      left.path === right.path &&
      left.name === right.name &&
      left.assetType === right.assetType &&
      left.stableUri === right.stableUri &&
      left.catalogId === right.catalogId &&
      left.catalogLabel === right.catalogLabel
    );
  }
  if (left.kind === "folder" && right.kind === "folder") {
    return (
      left.path === right.path &&
      left.name === right.name &&
      left.fileCount === right.fileCount &&
      left.itemCount === right.itemCount
    );
  }
  if (left.kind === "subasset" && right.kind === "subasset") {
    return (
      left.path === right.path &&
      left.name === right.name &&
      left.parentPath === right.parentPath &&
      left.parentName === right.parentName &&
      left.stableUri === right.stableUri &&
      left.subId === right.subId &&
      left.subKind === right.subKind &&
      left.detail === right.detail
    );
  }
  return false;
}

function sameNumberArray(
  left: readonly number[] | undefined,
  right: readonly number[] | undefined
): boolean {
  if (left === undefined || right === undefined) {
    return left === right;
  }
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

function sameDragIntentTarget(
  left: EditorDragIntentTarget | undefined,
  right: EditorDragIntentTarget | undefined
): boolean {
  if (left === undefined || right === undefined) {
    return left === right;
  }
  return (
    left.kind === right.kind &&
    left.entity === right.entity &&
    left.path === right.path &&
    left.position === right.position &&
    left.effect === right.effect &&
    left.label === right.label &&
    left.valid === right.valid
  );
}

function sameDragIntent(
  left: EditorDragIntentValue | null,
  right: EditorDragIntentValue | null
): boolean {
  if (left === null || right === null) {
    return left === right;
  }
  return (
    left.kind === right.kind &&
    left.source === right.source &&
    left.entity === right.entity &&
    sameNumberArray(left.entities, right.entities) &&
    left.path === right.path &&
    left.uri === right.uri &&
    left.assetType === right.assetType &&
    left.sub === right.sub &&
    left.label === right.label &&
    left.effect === right.effect &&
    sameDragIntentTarget(left.target, right.target)
  );
}
