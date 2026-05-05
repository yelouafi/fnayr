import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { CommandBuffer, createWorld } from "@fnayr/ecs";
import { createCameraSyncSystem } from "./cameras";
import { RenderSurface, type RenderSurfaceRenderer } from "./render-surface";
import { RenderRuntime } from "./runtime";
import { createTransformSyncSystem } from "./systems";
import { threeEngineRegistry } from "./components";

function setup() {
  const world = createWorld(threeEngineRegistry);
  const runtime = new RenderRuntime(world);
  const commands = new CommandBuffer(world);
  const cameraSync = createCameraSyncSystem<typeof threeEngineRegistry>(runtime);
  const transformSync = createTransformSyncSystem(runtime);

  function frame(fn?: () => void) {
    world.beginFrame();
    fn?.();
    cameraSync(world, 0, commands);
    transformSync(world, 0, commands);
    commands.flush();
    world.endFrame();
  }

  return { world, runtime, commands, cameraSync, transformSync, frame };
}

function createFakeRenderer(): RenderSurfaceRenderer & {
  setPixelRatio: ReturnType<typeof vi.fn>;
  setSize: ReturnType<typeof vi.fn>;
  render: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
} {
  return {
    setPixelRatio: vi.fn(),
    setSize: vi.fn(),
    render: vi.fn(),
    dispose: vi.fn(),
  };
}

describe("three-engine camera sync", () => {
  it("keeps camera schemas serializable engine data", () => {
    expect(threeEngineRegistry.PerspectiveCamera.type).toBe("object");
    expect(threeEngineRegistry.OrthographicCamera.type).toBe("object");
    expect(threeEngineRegistry.ActiveCamera.type).toBe("tag");
    expect(threeEngineRegistry.PerspectiveCamera.properties.fov.default).toBe(60);
    expect(threeEngineRegistry.OrthographicCamera.properties.left.default).toBe(-1);
  });

  it("creates an active perspective camera and applies Transform3D", () => {
    const { world, runtime, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "Transform3D", {
        position: [3, 4, 5],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      });
      world.setComponent(entity, "PerspectiveCamera", {
        fov: 75,
        near: 0.25,
        far: 250,
        zoom: 1.5,
      });
      world.setComponent(entity, "ActiveCamera");
    });

    const camera = runtime.get(entity);
    expect(camera).toBeInstanceOf(THREE.PerspectiveCamera);
    expect(runtime.getActiveCameraEntity()).toBe(entity);
    expect(runtime.getActiveCamera()).toBe(camera);
    expect((camera as THREE.PerspectiveCamera).fov).toBe(75);
    expect((camera as THREE.PerspectiveCamera).near).toBe(0.25);
    expect((camera as THREE.PerspectiveCamera).far).toBe(250);
    expect((camera as THREE.PerspectiveCamera).zoom).toBe(1.5);
    expect(camera?.position.toArray()).toEqual([3, 4, 5]);
  });

  it("updates perspective camera properties and switches active camera", () => {
    const { world, runtime, frame } = setup();
    const first = world.createEntity();
    const second = world.createEntity();

    frame(() => {
      world.setComponent(first, "PerspectiveCamera");
      world.setComponent(first, "ActiveCamera");
      world.setComponent(second, "PerspectiveCamera", {
        fov: 45,
        near: 0.1,
        far: 100,
        zoom: 1,
      });
    });

    const firstCamera = runtime.get(first) as THREE.PerspectiveCamera;
    const secondCamera = runtime.get(second) as THREE.PerspectiveCamera;
    expect(runtime.getActiveCamera()).toBe(firstCamera);

    frame(() => {
      const data = world.getMut(first, "PerspectiveCamera")!;
      data.fov = 50;
      data.near = 0.5;
      data.far = 500;
      data.zoom = 2;
      world.removeComponent(first, "ActiveCamera");
      world.setComponent(second, "ActiveCamera");
    });

    expect(firstCamera.fov).toBe(50);
    expect(firstCamera.near).toBe(0.5);
    expect(firstCamera.far).toBe(500);
    expect(firstCamera.zoom).toBe(2);
    expect(runtime.getActiveCameraEntity()).toBe(second);
    expect(runtime.getActiveCamera()).toBe(secondCamera);
  });

  it("creates, updates, and removes orthographic cameras", () => {
    const { world, runtime, frame } = setup();
    const entity = world.createEntity();

    frame(() => {
      world.setComponent(entity, "OrthographicCamera", {
        left: -2,
        right: 2,
        top: 3,
        bottom: -3,
        near: 0.5,
        far: 100,
        zoom: 1,
      });
      world.setComponent(entity, "ActiveCamera");
    });

    const camera = runtime.get(entity) as THREE.OrthographicCamera;
    expect(camera).toBeInstanceOf(THREE.OrthographicCamera);
    expect(camera.left).toBe(-2);
    expect(camera.top).toBe(3);
    expect(runtime.getActiveCamera()).toBe(camera);

    frame(() => {
      const data = world.getMut(entity, "OrthographicCamera")!;
      data.left = -4;
      data.right = 4;
      data.zoom = 2;
    });

    expect(camera.left).toBe(-4);
    expect(camera.right).toBe(4);
    expect(camera.zoom).toBe(2);

    frame(() => {
      world.removeComponent(entity, "OrthographicCamera");
    });

    expect(runtime.get(entity)).toBeUndefined();
    expect(runtime.getActiveCamera()).toBeUndefined();
  });
});

describe("three-engine render surface", () => {
  it("resizes the renderer, updates perspective aspect, and renders active camera", () => {
    const { world, runtime, frame } = setup();
    const entity = world.createEntity();
    frame(() => {
      world.setComponent(entity, "PerspectiveCamera");
      world.setComponent(entity, "ActiveCamera");
    });
    const camera = runtime.getActiveCamera() as THREE.PerspectiveCamera;
    const renderer = createFakeRenderer();
    const surface = new RenderSurface(runtime, renderer, {
      pixelRatio: () => 2,
    });

    surface.resize(800, 400);

    expect(renderer.setPixelRatio).toHaveBeenCalledWith(2);
    expect(renderer.setSize).toHaveBeenCalledWith(800, 400, false);
    expect(camera.aspect).toBe(2);

    expect(surface.render()).toBe(true);
    expect(renderer.render).toHaveBeenCalledWith(runtime.scene, camera);

    surface.dispose();
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
  });

  it("reports false when rendering without an active camera", () => {
    const world = createWorld(threeEngineRegistry);
    const runtime = new RenderRuntime(world);
    const renderer = createFakeRenderer();
    const surface = new RenderSurface(runtime, renderer);

    expect(surface.render()).toBe(false);
    expect(renderer.render).not.toHaveBeenCalled();
  });
});
