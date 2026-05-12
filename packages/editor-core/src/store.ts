import type {
  ComponentRegistry,
  ComponentType,
  EcsWorld,
  ResourceRegistry,
} from "@fnayr/ecs";
import {
  EDITOR_SELECTED,
  getEditorFocusedComponentType,
  getEditorPrimarySelectedEntity,
  getEditorSelectedEntities,
  getEditorSelectionState,
  hasEditorComponentType,
  isEditorSelectable,
  setEditorSelectionState,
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
  private selectedEntities: number[] = [];
  private selectedComponentType: string | null = null;
  private readonly selectionListeners = new Set<() => void>();
  private readonly entityListeners = new Set<() => void>();
  private readonly sceneListeners = new Set<() => void>();
  private entityVersion = 0;
  private selectionVersion = 0;
  private sceneVersion = 0;
  private sceneId: string | null = null;
  private sceneName: string | null = null;
  private sceneDirty = false;
  private dirtySuppressionDepth = 0;
  private selectionMutationDepth = 0;
  private readonly unsubComponentChanged: () => void;
  private readonly unsubEntityDestroyed: () => void;

  constructor(private readonly world: EcsWorld<R, Res>) {
    this.unsubComponentChanged = world.onComponentChanged(
      (entity: number, type: string) => {
        if (type === EDITOR_SELECTED && this.selectionMutationDepth === 0) {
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
      this.entityVersion++;
      this.notifyEntities();
      this.markDirty();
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
    this.selectionListeners.clear();
    this.entityListeners.clear();
    this.sceneListeners.clear();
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
  }
}
