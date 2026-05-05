import * as THREE from "three";
import type {
  Commands,
  ComponentRegistry,
  ComponentType,
  System,
  World,
} from "@fnayr/ecs";
import type {
  OrthographicCameraData,
  PerspectiveCameraData,
  Transform3DData,
} from "./components";
import type { RenderRuntime } from "./runtime";
import { applyTransform } from "./systems";

export type CameraSyncSystemOptions<R extends ComponentRegistry> = {
  perspectiveComponent?: ComponentType<R>;
  orthographicComponent?: ComponentType<R>;
  activeCameraComponent?: ComponentType<R>;
  transformComponent?: ComponentType<R>;
  defaultAspect?: number;
};

function getComponent<R extends ComponentRegistry, T>(
  world: World<R>,
  entity: number,
  type: ComponentType<R>,
): T | undefined {
  return world.getComponent(entity, type) as T | undefined;
}

function applyInitialTransform<R extends ComponentRegistry>(
  camera: THREE.Camera,
  entity: number,
  world: World<R>,
  transformComponent: ComponentType<R>,
): void {
  const transform = getComponent<R, Transform3DData>(
    world,
    entity,
    transformComponent,
  );
  if (transform) {
    applyTransform(camera, transform);
  }
}

function updatePerspectiveCamera(
  camera: THREE.PerspectiveCamera,
  data: PerspectiveCameraData,
): void {
  camera.fov = data.fov;
  camera.near = data.near;
  camera.far = data.far;
  camera.zoom = data.zoom;
  camera.updateProjectionMatrix();
}

function updateOrthographicCamera(
  camera: THREE.OrthographicCamera,
  data: OrthographicCameraData,
): void {
  camera.left = data.left;
  camera.right = data.right;
  camera.top = data.top;
  camera.bottom = data.bottom;
  camera.near = data.near;
  camera.far = data.far;
  camera.zoom = data.zoom;
  camera.updateProjectionMatrix();
}

function createPerspectiveCamera<R extends ComponentRegistry>(
  entity: number,
  data: PerspectiveCameraData,
  world: World<R>,
  runtime: RenderRuntime<R>,
  transformComponent: ComponentType<R>,
  aspect: number,
): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(
    data.fov,
    aspect,
    data.near,
    data.far,
  );
  camera.userData.entityId = entity;
  updatePerspectiveCamera(camera, data);
  applyInitialTransform(camera, entity, world, transformComponent);
  runtime.set(entity, camera);
  runtime.scene.add(camera);
  return camera;
}

function createOrthographicCamera<R extends ComponentRegistry>(
  entity: number,
  data: OrthographicCameraData,
  world: World<R>,
  runtime: RenderRuntime<R>,
  transformComponent: ComponentType<R>,
): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(
    data.left,
    data.right,
    data.top,
    data.bottom,
    data.near,
    data.far,
  );
  camera.userData.entityId = entity;
  updateOrthographicCamera(camera, data);
  applyInitialTransform(camera, entity, world, transformComponent);
  runtime.set(entity, camera);
  runtime.scene.add(camera);
  return camera;
}

export function createCameraSyncSystem<R extends ComponentRegistry>(
  runtime: RenderRuntime<R>,
  options: CameraSyncSystemOptions<R> = {},
): System<R> {
  const perspectiveComponent = (options.perspectiveComponent ??
    "PerspectiveCamera") as ComponentType<R>;
  const orthographicComponent = (options.orthographicComponent ??
    "OrthographicCamera") as ComponentType<R>;
  const activeCameraComponent = (options.activeCameraComponent ??
    "ActiveCamera") as ComponentType<R>;
  const transformComponent = (options.transformComponent ??
    "Transform3D") as ComponentType<R>;
  const defaultAspect = options.defaultAspect ?? 1;

  function hasActiveCamera(world: World<R>, entity: number): boolean {
    return world.hasComponent(entity, activeCameraComponent);
  }

  function setActiveIfTracked(entity: number): boolean {
    const obj = runtime.get(entity);
    if (!(obj instanceof THREE.Camera)) {
      return false;
    }
    runtime.setActiveCamera(entity);
    return true;
  }

  function reconcileActiveCamera(world: World<R>): void {
    const activeEntity = runtime.getActiveCameraEntity();
    if (
      activeEntity !== undefined &&
      world.isAlive(activeEntity) &&
      hasActiveCamera(world, activeEntity) &&
      runtime.get(activeEntity) instanceof THREE.Camera
    ) {
      return;
    }

    runtime.setActiveCamera(undefined);
    world.forEachEntity((entity) => {
      if (runtime.getActiveCameraEntity() !== undefined) {
        return;
      }
      if (hasActiveCamera(world, entity)) {
        setActiveIfTracked(entity);
      }
    });
  }

  return (world: World<R>, _dt: number, _commands: Commands<R>) => {
    for (const entity of world.getRemoved(perspectiveComponent)) {
      runtime.delete(entity);
    }
    for (const entity of world.getRemoved(orthographicComponent)) {
      runtime.delete(entity);
    }

    for (const entity of world.getAdded(perspectiveComponent)) {
      const data = getComponent<R, PerspectiveCameraData>(
        world,
        entity,
        perspectiveComponent,
      );
      if (!data) {
        continue;
      }
      createPerspectiveCamera(
        entity,
        data,
        world,
        runtime,
        transformComponent,
        defaultAspect,
      );
    }
    for (const entity of world.getAdded(orthographicComponent)) {
      const data = getComponent<R, OrthographicCameraData>(
        world,
        entity,
        orthographicComponent,
      );
      if (!data) {
        continue;
      }
      createOrthographicCamera(entity, data, world, runtime, transformComponent);
    }

    for (const entity of world.getUpdated(perspectiveComponent)) {
      const data = getComponent<R, PerspectiveCameraData>(
        world,
        entity,
        perspectiveComponent,
      );
      if (!data) {
        runtime.delete(entity);
        continue;
      }
      const obj = runtime.get(entity);
      if (obj instanceof THREE.PerspectiveCamera) {
        updatePerspectiveCamera(obj, data);
      } else {
        createPerspectiveCamera(
          entity,
          data,
          world,
          runtime,
          transformComponent,
          defaultAspect,
        );
      }
    }
    for (const entity of world.getUpdated(orthographicComponent)) {
      const data = getComponent<R, OrthographicCameraData>(
        world,
        entity,
        orthographicComponent,
      );
      if (!data) {
        runtime.delete(entity);
        continue;
      }
      const obj = runtime.get(entity);
      if (obj instanceof THREE.OrthographicCamera) {
        updateOrthographicCamera(obj, data);
      } else {
        createOrthographicCamera(entity, data, world, runtime, transformComponent);
      }
    }

    for (const entity of world.getAdded(activeCameraComponent)) {
      setActiveIfTracked(entity);
    }
    for (const entity of world.getUpdated(activeCameraComponent)) {
      setActiveIfTracked(entity);
    }
    for (const entity of world.getRemoved(activeCameraComponent)) {
      if (runtime.getActiveCameraEntity() === entity) {
        runtime.setActiveCamera(undefined);
      }
    }

    for (const entity of world.getAdded(perspectiveComponent)) {
      if (hasActiveCamera(world, entity)) {
        setActiveIfTracked(entity);
      }
    }
    for (const entity of world.getAdded(orthographicComponent)) {
      if (hasActiveCamera(world, entity)) {
        setActiveIfTracked(entity);
      }
    }

    reconcileActiveCamera(world);
  };
}
