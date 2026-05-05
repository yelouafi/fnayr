import * as THREE from "three";
import type {
  ComponentRegistry,
  EntityId,
  ResourceRegistry,
  World,
} from "@fnayr/ecs";

export function disposeObject3D(obj: THREE.Object3D): void {
  obj.removeFromParent();
  obj.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      node.geometry?.dispose();
      if (Array.isArray(node.material)) {
        node.material.forEach((material) => material.dispose());
      } else {
        node.material?.dispose();
      }
    }
  });
}

/**
 * Runtime-only mapping between ECS entities and Three.js objects.
 * Components stay serializable; Three objects live here.
 */
export class RenderRuntime<
  R extends ComponentRegistry = ComponentRegistry,
  Res extends ResourceRegistry = {},
> {
  readonly scene: THREE.Scene;
  private readonly objectOf = new Map<EntityId, THREE.Object3D>();
  private readonly unsubscribe: () => void;

  constructor(world: World<R, Res>, scene?: THREE.Scene) {
    this.scene = scene ?? new THREE.Scene();
    this.unsubscribe = (world as any).onEntityDestroyed((entity: EntityId) => {
      this.delete(entity);
    });
  }

  get(entity: EntityId): THREE.Object3D | undefined {
    return this.objectOf.get(entity);
  }

  set(entity: EntityId, obj: THREE.Object3D): void {
    const prev = this.objectOf.get(entity);
    if (prev && prev !== obj) {
      disposeObject3D(prev);
    }
    this.objectOf.set(entity, obj);
  }

  delete(entity: EntityId): boolean {
    const obj = this.objectOf.get(entity);
    if (!obj) {
      return false;
    }
    this.detachTrackedDescendants(entity, obj);
    disposeObject3D(obj);
    this.objectOf.delete(entity);
    return true;
  }

  has(entity: EntityId): boolean {
    return this.objectOf.has(entity);
  }

  forEach(fn: (entity: EntityId, obj: THREE.Object3D) => void): void {
    this.objectOf.forEach((obj, entity) => fn(entity, obj));
  }

  dispose(): void {
    this.unsubscribe();
    for (const entity of Array.from(this.objectOf.keys())) {
      this.delete(entity);
    }
  }

  private detachTrackedDescendants(
    entity: EntityId,
    root: THREE.Object3D
  ): void {
    for (const [otherEntity, obj] of this.objectOf) {
      if (otherEntity === entity) {
        continue;
      }
      let parent = obj.parent;
      while (parent) {
        if (parent === root) {
          this.scene.add(obj);
          break;
        }
        parent = parent.parent;
      }
    }
  }
}
