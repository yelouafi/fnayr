import { describe, expect, it } from "vitest";
import { createWorld, type EcsWorld } from "../engine/ecs/world";
import { Hierarchy } from "../engine/ecs/hierarchy";
import {
  renderingRegistry,
  renderingResources,
} from "../engine/rendering/components";
import {
  replaceEditorScene,
  serializeEditorScene,
} from "./scenePersistence";

function findEntityByName(
  world: EcsWorld<typeof renderingRegistry>,
  name: string
): number | undefined {
  for (const entity of world.entities()) {
    const meta = world.getComponent(entity, "Meta");
    if (meta?.name === name) {
      return entity;
    }
  }
  return undefined;
}

describe("scenePersistence", () => {
  it("serializes authored entities and hierarchy without runtime resources", () => {
    const world = createWorld(renderingRegistry, {
      resources: renderingResources,
    });
    const hierarchy = new Hierarchy(world);
    world.setResource("LoadingState", {
      pending: 1,
      ready: 2,
      failed: 0,
      total: 3,
      blockGameplay: false,
    });

    const camera = world.createEntity();
    world.setComponent(camera, "Meta", { name: "Main Camera" });
    world.setComponent(camera, "Transform3D", {
      position: [0, 1.6, 5],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    world.setComponent(camera, "PerspectiveCamera", {
      fov: 60,
      near: 0.1,
      far: 100,
      zoom: 1,
    });
    world.setComponent(camera, "ActiveCamera");

    const child = world.createEntity();
    world.setComponent(child, "Meta", { name: "Camera Child" });
    hierarchy.setParent(child, camera);

    const json = serializeEditorScene(world, hierarchy);

    expect(json.resources).toBeUndefined();
    expect(json.entities).toHaveLength(2);
    expect(json.entities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          components: expect.objectContaining({
            Meta: { name: "Main Camera" },
            PerspectiveCamera: {
              fov: 60,
              near: 0.1,
              far: 100,
              zoom: 1,
            },
            ActiveCamera: true,
          }),
        }),
        expect.objectContaining({
          parent: camera,
          components: expect.objectContaining({
            Meta: { name: "Camera Child" },
          }),
        }),
      ])
    );
  });

  it("replaces the scene generically and restores component data with fresh ids", () => {
    const world = createWorld(renderingRegistry, {
      resources: renderingResources,
    });
    const hierarchy = new Hierarchy(world);

    const stale = world.createEntity();
    world.setComponent(stale, "Meta", { name: "Old Entity" });

    const result = replaceEditorScene(world, hierarchy, {
      version: 1,
      resources: {
        LoadingState: {
          pending: 99,
        },
      },
      entities: [
        {
          id: 10,
          components: {
            Meta: { name: "Main Camera" },
            Transform3D: {
              position: [0, 1.6, 5],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
            },
            PerspectiveCamera: {
              fov: 70,
              near: 0.2,
              far: 500,
              zoom: 1,
            },
            ActiveCamera: {},
          },
        },
        {
          id: 11,
          parent: 10,
          components: {
            Meta: { name: "RobotMesh" },
            Transform3D: {
              position: [1, 0, 2],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
            },
            ModelRenderer: {
              asset: {
                kind: "asset",
                type: "glb",
                uri: "asset:models-robot",
                sub: "mesh/RobotMesh",
                options: {},
              },
            },
          },
        },
      ],
    });

    expect(result.issues).toEqual([]);
    expect(findEntityByName(world, "Old Entity")).toBeUndefined();

    const camera = findEntityByName(world, "Main Camera");
    const model = findEntityByName(world, "RobotMesh");
    expect(camera).toBeDefined();
    expect(model).toBeDefined();
    expect(camera).not.toBe(10);
    expect(model).not.toBe(11);
    expect(hierarchy.getParent(model!)).toBe(camera);
    expect(world.getComponent(camera!, "PerspectiveCamera")).toMatchObject({
      fov: 70,
      near: 0.2,
      far: 500,
    });
    expect(world.getComponent(model!, "ModelRenderer")?.asset).toMatchObject({
      uri: "asset:models-robot",
      sub: "mesh/RobotMesh",
    });
  });
});
