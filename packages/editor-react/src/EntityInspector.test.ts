import { describe, expect, it, vi } from "vitest";
import { createWorld, Hierarchy, s } from "@fnayr/ecs";
import { MeshRenderer } from "@fnayr/three-engine";
import type { MeshRendererData } from "@fnayr/three-engine";
import type { AssetManifestStore } from "@fnayr/editor-assets";
import {
  getComponentDefaultValue,
  getInitialCollapsedComponents,
  getLocalTransformFromInspectorValue,
  getTransformInspectorValue,
} from "./EntityInspector";
import {
  EDITOR_HOVERED,
  EDITOR_HIDDEN,
  EDITOR_LOCKED,
  EDITOR_SELECTABLE,
  EDITOR_SELECTED,
  editorStateRegistry,
} from "@fnayr/editor-core";
import {
  canAddComponentType,
  canEditEntityComponents,
  createAddComponentAuthoringCommand,
  createComponentAuthoringRepairCommand,
  createRemoveComponentAuthoringCommand,
  getComponentAddOptionGroups,
  getComponentAuthoringDiagnostics,
  getComponentAuthoringPolicy,
  getEntityComponentAuthoringDiagnostics,
  isEntityAuthoringLocked,
  isComponentVisible,
  isComponentRemovable,
} from "./componentAuthoringPolicy";

function makeAssetManifestStore(): AssetManifestStore {
  return {
    manifest: { version: 1, assets: [] },
    getEntry: vi.fn(() => undefined),
    getStableUriForPath: vi.fn((path: string) =>
      path === "materials/default.material.json"
        ? "asset:materials-default"
        : undefined
    ),
  } as unknown as AssetManifestStore;
}

describe("EntityInspector helpers", () => {
  const registry = {
    Transform3D: s.object({
      position: s.tuple([s.number(), s.number(), s.number()]),
      rotation: s.tuple([s.number(), s.number(), s.number(), s.number()]),
      scale: s.tuple([s.number(), s.number(), s.number()]),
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

});

describe("component authoring policy", () => {
  const registry = {
    ...editorStateRegistry,
    Meta: s.object({ name: s.string({ default: "" }) }),
    Transform3D: s.object({
      position: s.tuple([s.number(), s.number(), s.number()]),
      rotation: s.tuple([s.number(), s.number(), s.number(), s.number()]),
      scale: s.tuple([s.number(), s.number(), s.number()]),
    }),
    MeshRenderer: s.object({}),
    ModelRenderer: s.object({}),
    DirectionalLight: s.object({ intensity: s.number({ default: 1 }) }),
    PointLight: s.object({ intensity: s.number({ default: 1 }) }),
    PerspectiveCamera: s.object({ fov: s.number({ default: 60 }) }),
    OrthographicCamera: s.object({ zoom: s.number({ default: 1 }) }),
    ActiveCamera: s.tag(),
    Spin: s.object({ speed: s.number({ default: 1 }) }),
    CustomGameplay: s.object({ enabled: s.boolean({ default: true }) }),
    LightMode: s.tagged("kind", {
      warm: s.object({
        kind: s.literal("warm"),
        intensity: s.number({ default: 2 }),
      }),
      cool: s.object({
        kind: s.literal("cool"),
        intensity: s.number({ default: 3 }),
      }),
    }),
  } as const;

  function optionValues(existing: string[]) {
    return getComponentAddOptionGroups(registry, existing).flatMap((group) =>
      group.options.map((option) => option.value)
    );
  }

  it("marks core components as non-removable", () => {
    expect(isComponentRemovable("Meta")).toBe(false);
    expect(isComponentRemovable("Transform3D")).toBe(false);
    expect(isComponentRemovable("MeshRenderer")).toBe(true);
  });

  it("uses readable labels and groups known components", () => {
    expect(getComponentAuthoringPolicy("MeshRenderer")).toMatchObject({
      label: "Mesh Renderer",
      group: "Rendering",
    });
    expect(getComponentAuthoringPolicy("CustomGameplay")).toMatchObject({
      label: "CustomGameplay",
      group: "Other",
    });
  });

  it("hides existing components and mutually-exclusive peers from the add menu", () => {
    const options = optionValues([
      "Meta",
      "Transform3D",
      "MeshRenderer",
      "DirectionalLight",
      "PerspectiveCamera",
      EDITOR_LOCKED,
    ]);

    expect(options).not.toContain("Meta");
    expect(options).not.toContain("Transform3D");
    expect(options).not.toContain("MeshRenderer");
    expect(options).not.toContain("ModelRenderer");
    expect(options).not.toContain("PointLight");
    expect(options).not.toContain("OrthographicCamera");
    expect(options).not.toContain(EDITOR_LOCKED);
    expect(options).toContain("Spin");
    expect(options).toContain("CustomGameplay");
  });

  it("hides internal editor state components from normal authoring UI", () => {
    expect(isComponentVisible(EDITOR_SELECTED)).toBe(false);
    expect(isComponentVisible(EDITOR_HOVERED)).toBe(false);
    expect(isComponentVisible(EDITOR_LOCKED)).toBe(false);
    expect(isComponentVisible(EDITOR_HIDDEN)).toBe(false);
    expect(canAddComponentType(registry, [], EDITOR_HOVERED)).toBe(false);
    expect(canAddComponentType(registry, [], EDITOR_LOCKED)).toBe(false);
    expect(canAddComponentType(registry, [], EDITOR_HIDDEN)).toBe(false);
    expect(isComponentRemovable(EDITOR_HOVERED)).toBe(false);
    expect(isComponentRemovable(EDITOR_LOCKED)).toBe(false);
    expect(isComponentRemovable(EDITOR_HIDDEN)).toBe(false);
  });

  it("groups add options by authoring category", () => {
    const groups = getComponentAddOptionGroups(registry, [
      "Meta",
      "Transform3D",
    ]);

    expect(groups.map((group) => group.label)).toEqual([
      "Rendering",
      "Lighting",
      "Camera",
      "Behavior",
      "Other",
    ]);
  });

  it("creates add options for tagged-union variants", () => {
    const options = optionValues(["Meta", "Transform3D"]);

    expect(options).toContain("LightMode::warm");
    expect(options).toContain("LightMode::cool");
  });

  it("rejects manual add attempts for exclusive peers", () => {
    expect(
      canAddComponentType(registry, ["PerspectiveCamera"], "OrthographicCamera")
    ).toBe(false);
    expect(canAddComponentType(registry, ["PerspectiveCamera"], "Spin")).toBe(
      true
    );
  });

  it("repairs exclusive peers when an add command is executed", () => {
    const world = createWorld(registry);
    const entity = world.createEntity();
    world.setComponent(entity, "MeshRenderer", {});

    const command = createAddComponentAuthoringCommand(
      world,
      entity,
      "ModelRenderer",
      {}
    );

    command?.execute();
    expect(world.hasComponent(entity, "MeshRenderer")).toBe(false);
    expect(world.hasComponent(entity, "ModelRenderer")).toBe(true);

    command?.undo();
    expect(world.hasComponent(entity, "MeshRenderer")).toBe(true);
    expect(world.hasComponent(entity, "ModelRenderer")).toBe(false);
  });

  it("adds a default perspective camera and clears other active cameras when adding ActiveCamera", () => {
    const world = createWorld(registry);
    const oldActive = world.createEntity();
    const nextActive = world.createEntity();
    world.setComponent(oldActive, "PerspectiveCamera", { fov: 75 });
    world.setComponent(oldActive, "ActiveCamera");

    const command = createAddComponentAuthoringCommand(
      world,
      nextActive,
      "ActiveCamera",
      true
    );

    command?.execute();
    expect(world.hasComponent(oldActive, "ActiveCamera")).toBe(false);
    expect(world.hasComponent(nextActive, "ActiveCamera")).toBe(true);
    expect(world.getComponent(nextActive, "PerspectiveCamera")).toEqual({
      fov: 60,
    });

    command?.undo();
    expect(world.hasComponent(oldActive, "ActiveCamera")).toBe(true);
    expect(world.hasComponent(nextActive, "ActiveCamera")).toBe(false);
    expect(world.hasComponent(nextActive, "PerspectiveCamera")).toBe(false);
  });

  it("removes ActiveCamera when removing the last camera component", () => {
    const world = createWorld(registry);
    const entity = world.createEntity();
    world.setComponent(entity, "PerspectiveCamera", { fov: 80 });
    world.setComponent(entity, "ActiveCamera");

    const command = createRemoveComponentAuthoringCommand(
      world,
      entity,
      "PerspectiveCamera"
    );

    command?.execute();
    expect(world.hasComponent(entity, "PerspectiveCamera")).toBe(false);
    expect(world.hasComponent(entity, "ActiveCamera")).toBe(false);

    command?.undo();
    expect(world.getComponent(entity, "PerspectiveCamera")).toEqual({ fov: 80 });
    expect(world.hasComponent(entity, "ActiveCamera")).toBe(true);
  });

  it("rejects remove commands for non-removable core components", () => {
    const world = createWorld(registry);
    const entity = world.createEntity();
    world.setComponent(entity, "Transform3D");

    expect(
      createRemoveComponentAuthoringCommand(world, entity, "Transform3D")
    ).toBeNull();
  });

  it("rejects inspector authoring commands for locked entities", () => {
    const world = createWorld(registry);
    const entity = world.createEntity();
    world.setComponent(entity, "MeshRenderer", {});
    world.setComponent(entity, EDITOR_LOCKED);

    expect(isEntityAuthoringLocked(world, entity)).toBe(true);
    expect(
      createAddComponentAuthoringCommand(world, entity, "Spin", { speed: 1 })
    ).toBeNull();
    expect(
      createRemoveComponentAuthoringCommand(world, entity, "MeshRenderer")
    ).toBeNull();

    const [diagnostic] = getEntityComponentAuthoringDiagnostics(world, entity);
    expect(diagnostic?.code).toBe("missing-required-component");
    expect(
      createComponentAuthoringRepairCommand(world, diagnostic!)
    ).toBeNull();
  });

  it("uses editor editability for inspector authoring commands", () => {
    const world = createWorld(registry);
    const hiddenEntity = world.createEntity();
    const unselectableEntity = world.createEntity();
    world.setComponent(hiddenEntity, EDITOR_HIDDEN);
    world.setComponent(unselectableEntity, EDITOR_SELECTABLE, {
      enabled: false,
      priority: 0,
    });

    expect(canEditEntityComponents(world, hiddenEntity)).toBe(true);
    expect(isEntityAuthoringLocked(world, hiddenEntity)).toBe(false);
    expect(
      createAddComponentAuthoringCommand(world, hiddenEntity, "Spin", {
        speed: 1,
      })
    ).not.toBeNull();

    expect(canEditEntityComponents(world, unselectableEntity)).toBe(false);
    expect(isEntityAuthoringLocked(world, unselectableEntity)).toBe(true);
    expect(
      createAddComponentAuthoringCommand(world, unselectableEntity, "Spin", {
        speed: 1,
      })
    ).toBeNull();
  });

  it("rejects inspector authoring commands that would modify another locked entity", () => {
    const world = createWorld(registry);
    const lockedActive = world.createEntity();
    const nextActive = world.createEntity();
    world.setComponent(lockedActive, "PerspectiveCamera", { fov: 70 });
    world.setComponent(lockedActive, "ActiveCamera");
    world.setComponent(lockedActive, EDITOR_LOCKED);

    expect(
      createAddComponentAuthoringCommand(world, nextActive, "ActiveCamera", true)
    ).toBeNull();
  });

  it("diagnoses missing required components and repairs them", () => {
    const world = createWorld(registry);
    const entity = world.createEntity();

    const [diagnostic] = getEntityComponentAuthoringDiagnostics(world, entity);
    expect(diagnostic).toMatchObject({
      code: "missing-required-component",
      componentTypes: ["Meta"],
    });

    const command = createComponentAuthoringRepairCommand(world, diagnostic!);
    command?.execute();

    expect(world.getComponent(entity, "Meta")).toEqual({ name: "" });
    expect(getEntityComponentAuthoringDiagnostics(world, entity)).toEqual([]);

    command?.undo();
    expect(world.hasComponent(entity, "Meta")).toBe(false);
  });

  it("diagnoses exclusive component conflicts and repairs them deterministically", () => {
    const world = createWorld(registry);
    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Entity" });
    world.setComponent(entity, "ModelRenderer", {});
    world.setComponent(entity, "MeshRenderer", {});

    const diagnostic = getEntityComponentAuthoringDiagnostics(world, entity).find(
      (item) => item.code === "exclusive-components"
    );
    expect(diagnostic?.componentTypes).toEqual([
      "MeshRenderer",
      "ModelRenderer",
    ]);

    const command = createComponentAuthoringRepairCommand(world, diagnostic!);
    command?.execute();

    expect(world.hasComponent(entity, "MeshRenderer")).toBe(true);
    expect(world.hasComponent(entity, "ModelRenderer")).toBe(false);
  });

  it("diagnoses ActiveCamera without a camera and repairs it with a default camera", () => {
    const world = createWorld(registry);
    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Camera" });
    world.setComponent(entity, "ActiveCamera");

    const diagnostic = getEntityComponentAuthoringDiagnostics(world, entity).find(
      (item) => item.code === "active-camera-without-camera"
    );

    const command = createComponentAuthoringRepairCommand(world, diagnostic!);
    command?.execute();

    expect(world.getComponent(entity, "PerspectiveCamera")).toEqual({
      fov: 60,
    });
    expect(getEntityComponentAuthoringDiagnostics(world, entity)).toEqual([]);
  });

  it("diagnoses multiple active cameras and repairs by keeping the first active entity", () => {
    const world = createWorld(registry);
    const first = world.createEntity();
    const second = world.createEntity();
    world.setComponent(first, "Meta", { name: "First" });
    world.setComponent(second, "Meta", { name: "Second" });
    world.setComponent(first, "PerspectiveCamera", { fov: 70 });
    world.setComponent(second, "PerspectiveCamera", { fov: 80 });
    world.setComponent(first, "ActiveCamera");
    world.setComponent(second, "ActiveCamera");

    const diagnostic = getComponentAuthoringDiagnostics(world).find(
      (item) => item.code === "multiple-active-cameras"
    );
    expect(diagnostic?.entities).toEqual([first, second]);
    expect(getEntityComponentAuthoringDiagnostics(world, second)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "multiple-active-cameras" }),
      ])
    );

    const command = createComponentAuthoringRepairCommand(world, diagnostic!);
    command?.execute();

    expect(world.hasComponent(first, "ActiveCamera")).toBe(true);
    expect(world.hasComponent(second, "ActiveCamera")).toBe(false);
  });
});
