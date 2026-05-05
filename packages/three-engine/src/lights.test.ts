import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { CommandBuffer, createWorld } from "@fnayr/ecs";
import {
  createBackgroundSyncSystem,
  createLightSyncSystem,
} from "./lights";
import { RenderRuntime } from "./runtime";
import { createTransformSyncSystem } from "./systems";
import { threeEngineRegistry } from "./components";

const HELPER_LAYER = 7;

function setup() {
  const world = createWorld(threeEngineRegistry);
  const scene = new THREE.Scene();
  const runtime = new RenderRuntime(world, scene);
  const commands = new CommandBuffer(world);
  const lightSync = createLightSyncSystem<typeof threeEngineRegistry>(scene, runtime, {
    helperLayer: HELPER_LAYER,
  });
  const transformSync = createTransformSyncSystem(runtime);

  function frame(fn?: () => void) {
    world.beginFrame();
    fn?.();
    lightSync(world, 0, commands);
    transformSync(world, 0, commands);
    commands.flush();
    world.endFrame();
  }

  return { world, scene, runtime, commands, lightSync, transformSync, frame };
}

function setupBackground() {
  const world = createWorld(threeEngineRegistry);
  const scene = new THREE.Scene();
  const commands = new CommandBuffer(world);
  const backgroundSync =
    createBackgroundSyncSystem<typeof threeEngineRegistry>(scene);

  function frame(fn?: () => void) {
    world.beginFrame();
    fn?.();
    backgroundSync(world, 0, commands);
    commands.flush();
    world.endFrame();
  }

  return { world, scene, commands, backgroundSync, frame };
}

function findInScene<T extends THREE.Object3D>(
  scene: THREE.Scene,
  entity: number,
  type?: new (...args: any[]) => T,
): T | undefined {
  return scene.children.find(
    (child) =>
      child.userData.entityId === entity && (type ? child instanceof type : true),
  ) as T | undefined;
}

function findHelper<T extends THREE.Object3D>(
  scene: THREE.Scene,
  type: new (...args: any[]) => T,
): T | undefined {
  return scene.children.find((child) => child instanceof type) as T | undefined;
}

describe("three-engine light sync", () => {
  it("keeps light and background schemas serializable engine data", () => {
    expect(threeEngineRegistry.DirectionalLight.type).toBe("object");
    expect(threeEngineRegistry.AmbientLight.type).toBe("object");
    expect(threeEngineRegistry.PointLight.type).toBe("object");
    expect(threeEngineRegistry.SpotLight.type).toBe("object");
    expect(threeEngineRegistry.Background.type).toBe("object");
    expect(threeEngineRegistry.DirectionalLight.properties.color.meta?.kind).toBe(
      "color",
    );
    expect(threeEngineRegistry.Background.properties.color.meta?.kind).toBe(
      "color",
    );
  });

  it("creates directional lights with helpers on the configured helper layer", () => {
    const ctx = setup();
    const entity = ctx.world.createEntity();

    ctx.frame(() => {
      ctx.world.setComponent(entity, "DirectionalLight", {
        color: [1, 0.5, 0.25, 1],
        intensity: 1.5,
      });
    });

    const light = findInScene(ctx.scene, entity, THREE.DirectionalLight);
    expect(light).toBeInstanceOf(THREE.DirectionalLight);
    expect(light?.intensity).toBe(1.5);
    expect(light?.color.r).toBe(1);
    expect(light?.color.g).toBe(0.5);
    expect(light?.color.b).toBe(0.25);
    expect(ctx.runtime.get(entity)).toBe(light);

    const helper = findHelper(ctx.scene, THREE.DirectionalLightHelper);
    expect(helper).toBeInstanceOf(THREE.DirectionalLightHelper);
    expect(helper?.userData.entityId).toBe(entity);
    expect(helper?.layers.isEnabled(HELPER_LAYER)).toBe(true);
    expect(helper?.layers.isEnabled(0)).toBe(false);
  });

  it("creates ambient lights without runtime tracking or helpers", () => {
    const ctx = setup();
    const entity = ctx.world.createEntity();

    ctx.frame(() => {
      ctx.world.setComponent(entity, "AmbientLight", {
        color: [0.25, 0.25, 0.25, 1],
        intensity: 2,
      });
    });

    const light = findInScene(ctx.scene, entity, THREE.AmbientLight);
    expect(light).toBeInstanceOf(THREE.AmbientLight);
    expect(light?.intensity).toBe(2);
    expect(ctx.runtime.get(entity)).toBeUndefined();
    expect(findHelper(ctx.scene, THREE.DirectionalLightHelper)).toBeUndefined();
    expect(findHelper(ctx.scene, THREE.PointLightHelper)).toBeUndefined();
  });

  it("updates point light properties and removes the light and helper", () => {
    const ctx = setup();
    const entity = ctx.world.createEntity();

    ctx.frame(() => {
      ctx.world.setComponent(entity, "PointLight", {
        color: [1, 1, 1, 1],
        intensity: 1,
        distance: 0,
        decay: 2,
      });
    });

    const light = findInScene(ctx.scene, entity, THREE.PointLight)!;
    expect(findHelper(ctx.scene, THREE.PointLightHelper)).toBeDefined();

    ctx.frame(() => {
      const data = ctx.world.getMut(entity, "PointLight")!;
      data.color = [0, 1, 0, 1];
      data.intensity = 5;
      data.distance = 50;
      data.decay = 1;
    });

    expect(light.color.g).toBe(1);
    expect(light.intensity).toBe(5);
    expect(light.distance).toBe(50);
    expect(light.decay).toBe(1);

    ctx.frame(() => {
      ctx.world.removeComponent(entity, "PointLight");
    });

    expect(findInScene(ctx.scene, entity, THREE.PointLight)).toBeUndefined();
    expect(findHelper(ctx.scene, THREE.PointLightHelper)).toBeUndefined();
    expect(ctx.runtime.get(entity)).toBeUndefined();
  });

  it("applies Transform3D to tracked positional lights", () => {
    const ctx = setup();
    const directional = ctx.world.createEntity();
    const point = ctx.world.createEntity();

    ctx.frame(() => {
      ctx.world.setComponent(directional, "Transform3D", {
        position: [5, 10, 7],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      });
      ctx.world.setComponent(directional, "DirectionalLight");

      ctx.world.setComponent(point, "Transform3D", {
        position: [3, 6, 9],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      });
      ctx.world.setComponent(point, "PointLight");
    });

    expect(
      findInScene(ctx.scene, directional, THREE.DirectionalLight)?.position.toArray(),
    ).toEqual([5, 10, 7]);
    expect(findInScene(ctx.scene, point, THREE.PointLight)?.position.toArray()).toEqual(
      [3, 6, 9],
    );

    ctx.frame(() => {
      ctx.world.getMut(directional, "Transform3D")!.position = [10, 20, 30];
      ctx.world.getMut(point, "Transform3D")!.position = [7, 8, 9];
    });

    expect(
      findInScene(ctx.scene, directional, THREE.DirectionalLight)?.position.toArray(),
    ).toEqual([10, 20, 30]);
    expect(findInScene(ctx.scene, point, THREE.PointLight)?.position.toArray()).toEqual(
      [7, 8, 9],
    );
  });

  it("syncs spot light properties and helper toggles", () => {
    const ctx = setup();
    const entity = ctx.world.createEntity();

    ctx.frame(() => {
      ctx.world.setComponent(entity, "SpotLight", {
        color: [1, 1, 1, 1],
        intensity: 1,
        distance: 0,
        angle: Math.PI / 3,
        penumbra: 0,
        decay: 2,
        castShadow: false,
        showHelper: false,
      });
    });

    const light = findInScene(ctx.scene, entity, THREE.SpotLight)!;
    expect(findHelper(ctx.scene, THREE.SpotLightHelper)).toBeUndefined();

    ctx.frame(() => {
      const data = ctx.world.getMut(entity, "SpotLight")!;
      data.color = [1, 0, 0, 1];
      data.intensity = 5;
      data.distance = 30;
      data.angle = Math.PI / 6;
      data.penumbra = 0.8;
      data.decay = 1;
      data.castShadow = true;
      data.showHelper = true;
    });

    expect(light.color.r).toBe(1);
    expect(light.color.g).toBe(0);
    expect(light.intensity).toBe(5);
    expect(light.distance).toBe(30);
    expect(light.angle).toBe(Math.PI / 6);
    expect(light.penumbra).toBe(0.8);
    expect(light.decay).toBe(1);
    expect(light.castShadow).toBe(true);
    expect(findHelper(ctx.scene, THREE.SpotLightHelper)).toBeDefined();

    ctx.frame(() => {
      ctx.world.getMut(entity, "SpotLight")!.showHelper = false;
    });

    expect(findHelper(ctx.scene, THREE.SpotLightHelper)).toBeUndefined();
  });

  it("removes spot lights and helpers together", () => {
    const ctx = setup();
    const entity = ctx.world.createEntity();

    ctx.frame(() => {
      ctx.world.setComponent(entity, "SpotLight", {
        color: [1, 1, 1, 1],
        intensity: 1,
        distance: 0,
        angle: Math.PI / 3,
        penumbra: 0,
        decay: 2,
        castShadow: false,
        showHelper: true,
      });
    });

    expect(findInScene(ctx.scene, entity, THREE.SpotLight)).toBeDefined();
    expect(findHelper(ctx.scene, THREE.SpotLightHelper)).toBeDefined();

    ctx.frame(() => {
      ctx.world.removeComponent(entity, "SpotLight");
    });

    expect(findInScene(ctx.scene, entity, THREE.SpotLight)).toBeUndefined();
    expect(findHelper(ctx.scene, THREE.SpotLightHelper)).toBeUndefined();
    expect(ctx.runtime.get(entity)).toBeUndefined();
  });

  it("uses schema defaults for light components", () => {
    const ctx = setup();
    const entity = ctx.world.createEntity();

    ctx.frame(() => {
      ctx.world.setComponent(entity, "DirectionalLight");
    });

    const light = findInScene(ctx.scene, entity, THREE.DirectionalLight)!;
    expect(light.intensity).toBe(1);
    expect(light.color.r).toBeCloseTo(0.8);
    expect(light.color.g).toBeCloseTo(0.8);
    expect(light.color.b).toBeCloseTo(0.8);
  });
});

describe("three-engine background sync", () => {
  it("applies, updates, and clears scene background data", () => {
    const ctx = setupBackground();
    const entity = ctx.world.createEntity();

    ctx.frame(() => {
      ctx.world.setComponent(entity, "Background", {
        color: [0.2, 0.4, 0.6],
        intensity: 2.5,
        blurriness: 0.7,
      });
    });

    expect(ctx.scene.background).toBeInstanceOf(THREE.Color);
    expect((ctx.scene.background as THREE.Color).r).toBeCloseTo(0.2);
    expect((ctx.scene.background as THREE.Color).g).toBeCloseTo(0.4);
    expect((ctx.scene.background as THREE.Color).b).toBeCloseTo(0.6);
    expect(ctx.scene.backgroundIntensity).toBe(2.5);
    expect(ctx.scene.backgroundBlurriness).toBeCloseTo(0.7);

    ctx.frame(() => {
      const data = ctx.world.getMut(entity, "Background")!;
      data.color = [1, 0, 0];
      data.intensity = 0.5;
      data.blurriness = 0.3;
    });

    expect((ctx.scene.background as THREE.Color).r).toBeCloseTo(1);
    expect((ctx.scene.background as THREE.Color).g).toBeCloseTo(0);
    expect((ctx.scene.background as THREE.Color).b).toBeCloseTo(0);
    expect(ctx.scene.backgroundIntensity).toBe(0.5);
    expect(ctx.scene.backgroundBlurriness).toBeCloseTo(0.3);

    ctx.frame(() => {
      ctx.world.removeComponent(entity, "Background");
    });

    expect(ctx.scene.background).toBeNull();
    expect(ctx.scene.backgroundIntensity).toBe(1);
    expect(ctx.scene.backgroundBlurriness).toBe(0);
  });

  it("uses schema defaults and handles destroy plus recreate in one frame", () => {
    const ctx = setupBackground();
    const oldEntity = ctx.world.createEntity();

    ctx.frame(() => {
      ctx.world.setComponent(oldEntity, "Background");
    });

    expect(ctx.scene.background).toBeInstanceOf(THREE.Color);
    expect((ctx.scene.background as THREE.Color).r).toBeCloseTo(0.8);
    expect(ctx.scene.backgroundIntensity).toBe(1);
    expect(ctx.scene.backgroundBlurriness).toBe(0);

    ctx.frame(() => {
      ctx.world.destroyEntity(oldEntity);
      const newEntity = ctx.world.createEntity();
      ctx.world.setComponent(newEntity, "Background", {
        color: [0.53, 0.81, 0.92],
        intensity: 1,
        blurriness: 0,
      });
    });

    expect(ctx.scene.background).toBeInstanceOf(THREE.Color);
    expect((ctx.scene.background as THREE.Color).r).toBeCloseTo(0.53);
    expect((ctx.scene.background as THREE.Color).g).toBeCloseTo(0.81);
    expect((ctx.scene.background as THREE.Color).b).toBeCloseTo(0.92);
  });
});
