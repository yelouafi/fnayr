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
        if (entity === this.selectedEntity) {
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
      if (entity === this.selectedEntity) {
        this.selectedEntity = null;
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

  selectEntity(entity: number | null): void {
    if (entity === this.selectedEntity) return;
    this.selectedEntity = entity;
    this.selectedComponentType = null;
    this.selectionVersion++;
    this.notifySelection();
  }

  focusEntityComponent(entity: number, componentType: string): void {
    if (!this.world.isAlive(entity)) {
      return;
    }
    this.selectedEntity = entity;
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

  getLastSceneId(): string | null {
    return localStorage.getItem(EditorStore.LAST_SCENE_KEY);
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
