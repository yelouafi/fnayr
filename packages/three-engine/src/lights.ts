import * as THREE from "three";
import type {
  Commands,
  ComponentRegistry,
  ComponentType,
  System,
  World,
} from "@fnayr/ecs";
import type { RenderRuntime } from "./runtime";
import type {
  AmbientLightData,
  BackgroundData,
  DirectionalLightData,
  PointLightData,
  SpotLightData,
} from "./components";

type EntityId = number;

export type LightSyncSystemOptions = {
  helperLayer?: number;
};

type HelperObject = THREE.Object3D & {
  update?: () => void;
  dispose?: () => void;
};

function updateHelper(helper: THREE.Object3D | undefined): void {
  (helper as HelperObject | undefined)?.update?.();
}

function disposeHelper(helper: THREE.Object3D): void {
  const disposable = helper as HelperObject;
  helper.removeFromParent();
  disposable.dispose?.();
}

function getComponent<R extends ComponentRegistry, T>(
  world: World<R>,
  entity: number,
  type: string,
): T | undefined {
  return world.getComponent(entity, type as ComponentType<R>) as T | undefined;
}

function setLightColor(light: THREE.Light, color: readonly number[]): void {
  light.color.setRGB(color[0], color[1], color[2]);
}

export function createBackgroundSyncSystem<R extends ComponentRegistry>(
  scene: THREE.Scene,
): System<R> {
  function applyBackground(data: BackgroundData): void {
    scene.background = new THREE.Color(data.color[0], data.color[1], data.color[2]);
    scene.backgroundIntensity = data.intensity;
    scene.backgroundBlurriness = data.blurriness;
  }

  return (world: World<R>, _dt: number, _commands: Commands<R>) => {
    for (const _entity of world.getRemoved("Background" as ComponentType<R>)) {
      scene.background = null;
      scene.backgroundIntensity = 1;
      scene.backgroundBlurriness = 0;
    }
    for (const entity of world.getAdded("Background" as ComponentType<R>)) {
      const data = getComponent<R, BackgroundData>(world, entity, "Background");
      if (data) {
        applyBackground(data);
      }
    }
    for (const entity of world.getUpdated("Background" as ComponentType<R>)) {
      const data = getComponent<R, BackgroundData>(world, entity, "Background");
      if (data) {
        applyBackground(data);
      }
    }
  };
}

export function createLightSyncSystem<R extends ComponentRegistry>(
  scene: THREE.Scene,
  runtime: RenderRuntime<R>,
  options: LightSyncSystemOptions = {},
): System<R> {
  const directionalLights = new Map<EntityId, THREE.DirectionalLight>();
  const pointLights = new Map<EntityId, THREE.PointLight>();
  const spotLights = new Map<EntityId, THREE.SpotLight>();
  const ambientLights = new Map<EntityId, THREE.AmbientLight>();
  const helpers = new Map<EntityId, THREE.Object3D>();

  function addHelper(entity: EntityId, helper: THREE.Object3D): void {
    helper.userData.entityId = entity;
    if (options.helperLayer !== undefined) {
      const helperLayer = options.helperLayer;
      helper.layers.set(helperLayer);
      helper.traverse((child) => child.layers.set(helperLayer));
    }
    helpers.set(entity, helper);
    scene.add(helper);
  }

  function removeHelper(entity: EntityId): void {
    const helper = helpers.get(entity);
    if (!helper) {
      return;
    }
    disposeHelper(helper);
    helpers.delete(entity);
  }

  return (world: World<R>, _dt: number, _commands: Commands<R>) => {
    for (const entity of world.getAdded("DirectionalLight" as ComponentType<R>)) {
      const data = getComponent<R, DirectionalLightData>(
        world,
        entity,
        "DirectionalLight",
      );
      if (!data) {
        continue;
      }
      const light = new THREE.DirectionalLight(
        new THREE.Color(data.color[0], data.color[1], data.color[2]),
        data.intensity,
      );
      light.userData.entityId = entity;
      directionalLights.set(entity, light);
      scene.add(light);
      runtime.set(entity, light);

      addHelper(entity, new THREE.DirectionalLightHelper(light, 1));
    }
    for (const entity of world.getRemoved("DirectionalLight" as ComponentType<R>)) {
      const light = directionalLights.get(entity);
      if (light) {
        light.removeFromParent();
        directionalLights.delete(entity);
        runtime.delete(entity);
      }
      removeHelper(entity);
    }
    for (const entity of world.getUpdated("DirectionalLight" as ComponentType<R>)) {
      const light = directionalLights.get(entity);
      const data = getComponent<R, DirectionalLightData>(
        world,
        entity,
        "DirectionalLight",
      );
      if (!light || !data) {
        continue;
      }
      setLightColor(light, data.color);
      light.intensity = data.intensity;
      updateHelper(helpers.get(entity));
    }

    for (const entity of world.getAdded("AmbientLight" as ComponentType<R>)) {
      const data = getComponent<R, AmbientLightData>(world, entity, "AmbientLight");
      if (!data) {
        continue;
      }
      const light = new THREE.AmbientLight(
        new THREE.Color(data.color[0], data.color[1], data.color[2]),
        data.intensity,
      );
      light.userData.entityId = entity;
      ambientLights.set(entity, light);
      scene.add(light);
    }
    for (const entity of world.getRemoved("AmbientLight" as ComponentType<R>)) {
      const light = ambientLights.get(entity);
      if (light) {
        light.removeFromParent();
        ambientLights.delete(entity);
      }
    }
    for (const entity of world.getUpdated("AmbientLight" as ComponentType<R>)) {
      const light = ambientLights.get(entity);
      const data = getComponent<R, AmbientLightData>(world, entity, "AmbientLight");
      if (!light || !data) {
        continue;
      }
      setLightColor(light, data.color);
      light.intensity = data.intensity;
    }

    for (const entity of world.getAdded("PointLight" as ComponentType<R>)) {
      const data = getComponent<R, PointLightData>(world, entity, "PointLight");
      if (!data) {
        continue;
      }
      const light = new THREE.PointLight(
        new THREE.Color(data.color[0], data.color[1], data.color[2]),
        data.intensity,
        data.distance,
        data.decay,
      );
      light.userData.entityId = entity;
      pointLights.set(entity, light);
      scene.add(light);
      runtime.set(entity, light);

      addHelper(entity, new THREE.PointLightHelper(light, 0.5));
    }
    for (const entity of world.getRemoved("PointLight" as ComponentType<R>)) {
      const light = pointLights.get(entity);
      if (light) {
        light.removeFromParent();
        pointLights.delete(entity);
        runtime.delete(entity);
      }
      removeHelper(entity);
    }
    for (const entity of world.getUpdated("PointLight" as ComponentType<R>)) {
      const light = pointLights.get(entity);
      const data = getComponent<R, PointLightData>(world, entity, "PointLight");
      if (!light || !data) {
        continue;
      }
      setLightColor(light, data.color);
      light.intensity = data.intensity;
      light.distance = data.distance;
      light.decay = data.decay;
      updateHelper(helpers.get(entity));
    }

    for (const entity of world.getAdded("SpotLight" as ComponentType<R>)) {
      const data = getComponent<R, SpotLightData>(world, entity, "SpotLight");
      if (!data) {
        continue;
      }
      const light = new THREE.SpotLight(
        new THREE.Color(data.color[0], data.color[1], data.color[2]),
        data.intensity,
        data.distance,
        data.angle,
        data.penumbra,
        data.decay,
      );
      light.castShadow = data.castShadow;
      light.userData.entityId = entity;
      spotLights.set(entity, light);
      scene.add(light);
      runtime.set(entity, light);

      if (data.showHelper) {
        addHelper(entity, new THREE.SpotLightHelper(light));
      }
    }
    for (const entity of world.getRemoved("SpotLight" as ComponentType<R>)) {
      const light = spotLights.get(entity);
      if (light) {
        light.removeFromParent();
        spotLights.delete(entity);
        runtime.delete(entity);
      }
      removeHelper(entity);
    }
    for (const entity of world.getUpdated("SpotLight" as ComponentType<R>)) {
      const light = spotLights.get(entity);
      const data = getComponent<R, SpotLightData>(world, entity, "SpotLight");
      if (!light || !data) {
        continue;
      }
      setLightColor(light, data.color);
      light.intensity = data.intensity;
      light.distance = data.distance;
      light.angle = data.angle;
      light.penumbra = data.penumbra;
      light.decay = data.decay;
      light.castShadow = data.castShadow;

      const existingHelper = helpers.get(entity);
      if (data.showHelper && !existingHelper) {
        addHelper(entity, new THREE.SpotLightHelper(light));
      } else if (!data.showHelper && existingHelper) {
        removeHelper(entity);
      } else {
        updateHelper(existingHelper);
      }
    }

    for (const helper of helpers.values()) {
      updateHelper(helper);
    }
  };
}
