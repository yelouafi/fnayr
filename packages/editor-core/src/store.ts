import type { EcsWorld } from "@fnayr/ecs";
import type { ComponentRegistry, ResourceRegistry } from "@fnayr/ecs";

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
  private readonly unsubComponentChanged: () => void;
  private readonly unsubEntityDestroyed: () => void;

  constructor(private readonly world: EcsWorld<R, Res>) {
    this.unsubComponentChanged = world.onComponentChanged(
      (entity: number, _type: string) => {
        if (this.selectedEntities.includes(entity)) {
          this.selectionVersion++;
          this.notifySelection();
        }
        // Component add/remove also affects entity tree display
        this.entityVersion++;
        this.notifyEntities();
        this.markDirty();
      }
    );

    this.unsubEntityDestroyed = world.onEntityDestroyed((entity: number) => {
      if (this.selectedEntities.includes(entity)) {
        this.selectedEntities = this.selectedEntities.filter(
          (selected) => selected !== entity
        );
        this.selectedEntity =
          this.selectedEntity === entity
            ? (this.selectedEntities[this.selectedEntities.length - 1] ?? null)
            : this.selectedEntity;
        if (this.selectedEntity === null) {
          this.selectedComponentType = null;
        }
        if (
          this.selectedEntity !== null &&
          !this.selectedEntities.includes(this.selectedEntity)
        ) {
          this.selectedEntity =
            this.selectedEntities[this.selectedEntities.length - 1] ?? null;
        }
        if (this.selectedEntities.length === 0) {
          this.selectedEntity = null;
        }
        if (this.selectedEntity === null) {
          this.selectedComponentType = null;
        }
        this.selectionVersion++;
        this.notifySelection();
      } else if (entity === this.selectedEntity) {
        this.selectedEntity = this.selectedEntities[0] ?? null;
        this.selectedComponentType = null;
        this.selectionVersion++;
        this.notifySelection();
      }
      this.entityVersion++;
      this.notifyEntities();
      this.markDirty();
    });
  }

  getSelectedEntity(): number | null {
    return this.selectedEntity;
  }

  getSelectedEntities(): readonly number[] {
    return this.selectedEntities;
  }

  isEntitySelected(entity: number): boolean {
    return this.selectedEntities.includes(entity);
  }

  selectEntity(entity: number | null): void {
    if (
      entity === this.selectedEntity &&
      this.selectedEntities.length === (entity === null ? 0 : 1)
    ) {
      return;
    }
    this.selectedEntity = entity;
    this.selectedEntities = entity === null ? [] : [entity];
    this.selectedComponentType = null;
    this.selectionVersion++;
    this.notifySelection();
  }

  selectEntities(entities: readonly number[]): void {
    const next: number[] = [];
    const seen = new Set<number>();
    for (const entity of entities) {
      if (!this.world.isAlive(entity) || seen.has(entity)) {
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

    this.selectedEntity = nextPrimary;
    this.selectedEntities = next;
    this.selectedComponentType = null;
    this.selectionVersion++;
    this.notifySelection();
  }

  addEntityToSelection(entity: number): void {
    if (!this.world.isAlive(entity)) {
      return;
    }
    if (this.selectedEntities.includes(entity)) {
      if (this.selectedEntity === entity) {
        return;
      }
      this.selectedEntity = entity;
      this.selectedComponentType = null;
      this.selectionVersion++;
      this.notifySelection();
      return;
    }
    this.selectedEntities = [...this.selectedEntities, entity];
    this.selectedEntity = entity;
    this.selectedComponentType = null;
    this.selectionVersion++;
    this.notifySelection();
  }

  removeEntityFromSelection(entity: number): void {
    if (!this.selectedEntities.includes(entity)) {
      return;
    }
    this.selectedEntities = this.selectedEntities.filter(
      (selected) => selected !== entity
    );
    this.selectedEntity =
      this.selectedEntity === entity
        ? (this.selectedEntities[this.selectedEntities.length - 1] ?? null)
        : this.selectedEntity;
    if (this.selectedEntities.length === 0) {
      this.selectedEntity = null;
    }
    this.selectedComponentType = null;
    this.selectionVersion++;
    this.notifySelection();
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
    this.selectedEntity = entity;
    this.selectedEntities = [entity];
    this.selectedComponentType = componentType;
    this.selectionVersion++;
    this.notifySelection();
  }

  getSelectedComponentType(): string | null {
    return this.selectedComponentType;
  }

  clearSelectedComponentType(): void {
    if (this.selectedComponentType === null) {
      return;
    }
    this.selectedComponentType = null;
    this.selectionVersion++;
    this.notifySelection();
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
}
