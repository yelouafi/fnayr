import { describe, expect, it, vi } from "vitest";
import { createWorld, Hierarchy, s } from "@fnayr/ecs";
import { MeshRenderer } from "@fnayr/three-engine";
import type { MeshRendererData } from "@fnayr/three-engine";
import type { AssetManifestStore } from "@fnayr/editor-assets";
import {
  applyMixedInspectorValue,
  getComponentDefaultValue,
  getAddableComponentTypes,
  getInitialCollapsedComponents,
  getInspectorSelectionEntities,
  getLocalTransformFromInspectorValue,
  getMixedInspectorValue,
  getSharedComponentTypes,
  getTransformInspectorValue,
} from "./EntityInspector";
import { isMixedValue } from "./fields/mixedValue";

function makeAssetManifestStore(): AssetManifestStore {
  return {
    manifest: { version: 1, assets: [] },
    getStableUriForPath: vi.fn((path: string) =>
      path === "materials/default.material.json"
        ? "asset:materials-default"
        : undefined
    ),
  } as unknown as AssetManifestStore;
}

describe("EntityInspector helpers", () => {
  const registry = {
    Meta: s.object({
      name: s.string({ default: "" }),
    }),
    Transform3D: s.object({
      position: s.tuple([s.number(), s.number(), s.number()]),
      rotation: s.tuple([s.number(), s.number(), s.number(), s.number()]),
      scale: s.tuple([s.number(), s.number(), s.number()]),
    }),
    Spin: s.object({
      speed: s.number({ default: 1 }),
    }),
  } as const;

  it("keeps Transform3D expanded and other components collapsed initially", () => {
    expect(
      getInitialCollapsedComponents({
        Meta: {},
        Transform3D: {},
        MeshRenderer: {},
      })
    ).toEqual({
      Meta: true,
      MeshRenderer: true,
    });
  });

  it("adds the editor default material when creating a MeshRenderer component", () => {
    const value = getComponentDefaultValue({
      type: "MeshRenderer",
      schema: MeshRenderer,
      assetManifestStore: makeAssetManifestStore(),
      projectFolderOpen: true,
    }) as MeshRendererData;

    expect(value).toMatchObject({
      geometry: { kind: "box", width: 1, height: 1, depth: 1 },
      material: {
        kind: "material",
        type: "material",
        uri: "asset:materials-default",
      },
      castShadow: false,
      receiveShadow: false,
    });
  });

  it("creates the selected tagged-union variant default", () => {
    const schema = s.tagged("kind", {
      ambient: s.object({
        kind: s.literal("ambient"),
        intensity: s.number({ default: 1 }),
      }),
      directional: s.object({
        kind: s.literal("directional"),
        intensity: s.number({ default: 2 }),
      }),
    });

    expect(
      getComponentDefaultValue({
        type: "Light",
        schema,
        variant: "directional",
        assetManifestStore: makeAssetManifestStore(),
        projectFolderOpen: true,
      })
    ).toEqual({
      kind: "directional",
      intensity: 2,
    });
  });

  it("maps Transform3D inspector values between local and world space", () => {
    const world = createWorld(registry);
    const hierarchy = new Hierarchy(world);
    const parent = world.createEntity();
    const child = world.createEntity();
    const childLocal = {
      position: [3, 4, 5] as [number, number, number],
      rotation: [0, 0, 0, 1] as [number, number, number, number],
      scale: [0.5, 2, 3] as [number, number, number],
    };
    world.setComponent(parent, "Transform3D", {
      position: [10, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [2, 1, 1],
    });
    world.setComponent(child, "Transform3D", childLocal);
    hierarchy.setParent(child, parent);

    expect(
      getTransformInspectorValue({
        world,
        hierarchy,
        entity: child,
        value: childLocal,
        space: "local",
      })
    ).toEqual(childLocal);
    expect(
      getTransformInspectorValue({
        world,
        hierarchy,
        entity: child,
        value: childLocal,
        space: "world",
      })
    ).toEqual({
      position: [16, 4, 5],
      rotation: [0, 0, 0, 1],
      scale: [1, 2, 3],
    });

    expect(
      getLocalTransformFromInspectorValue({
        world,
        hierarchy,
        entity: child,
        value: {
          position: [20, 4, 5],
          rotation: [0, 0, 0, 1],
          scale: [1, 2, 3],
        },
        space: "world",
      })
    ).toEqual({
      position: [5, 4, 5],
      rotation: [0, 0, 0, 1],
      scale: [0.5, 2, 3],
    });
  });

  it("derives shared and addable component types for multi-selection", () => {
    const world = createWorld(registry);
    const first = world.createEntity();
    const second = world.createEntity();
    const stale = world.createEntity();
    world.setComponent(first, "Meta", { name: "First" });
    world.setComponent(first, "Transform3D", {
      position: [0, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    world.setComponent(second, "Transform3D", {
      position: [1, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    world.destroyEntity(stale);

    const entities = getInspectorSelectionEntities({
      world,
      selectedEntity: first,
      selectedEntities: [first, second, stale],
    });

    expect(entities).toEqual([first, second]);
    expect(getSharedComponentTypes(world, entities)).toEqual(["Transform3D"]);
    expect(getAddableComponentTypes(world, entities)).toEqual(["Meta", "Spin"]);
  });

  it("computes mixed schema values and applies only edited leaves", () => {
    const schema = registry.Transform3D;
    const first = {
      position: [0, 1, 2],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    };
    const second = {
      position: [5, 1, 2],
      rotation: [0, 0, 0, 1],
      scale: [2, 1, 1],
    };

    const mixed = getMixedInspectorValue(schema, [first, second]) as {
      position: unknown[];
      scale: unknown[];
    };

    expect(isMixedValue(mixed.position[0])).toBe(true);
    expect(mixed.position[1]).toBe(1);
    expect(isMixedValue(mixed.scale[0])).toBe(true);

    const patched = applyMixedInspectorValue({
      schema,
      base: second,
      value: {
        ...mixed,
        position: [9, mixed.position[1], mixed.position[2]],
      },
    });

    expect(patched).toEqual({
      position: [9, 1, 2],
      rotation: [0, 0, 0, 1],
      scale: [2, 1, 1],
    });
  });
});
