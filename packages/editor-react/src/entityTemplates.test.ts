import { describe, expect, it } from "vitest";
import { createWorld, Hierarchy, s } from "@fnayr/ecs";
import type { MaterialGraphData } from "@fnayr/three-engine";
import {
  ENTITY_TEMPLATES,
  createEntityTemplateCommand,
  createEntityTemplateComponents,
  createModelAssetEntityTemplate,
  getEntityTemplate,
  modelAssetTemplateInputFromDraggedAsset,
} from "./entityTemplates";

const material: MaterialGraphData = {
  kind: "material",
  type: "material",
  uri: "asset:materials-default",
};

const vec3 = s.tuple([s.number(), s.number(), s.number()]);
const quat = s.tuple([s.number(), s.number(), s.number(), s.number()]);
const colorRgb = s.tuple([s.number(), s.number(), s.number()]);
const colorRgba = s.tuple([s.number(), s.number(), s.number(), s.number()]);

const registry = {
  Meta: s.object({
    name: s.string({ default: "" }),
  }),
  Transform3D: s.object({
    position: vec3,
    rotation: quat,
    scale: vec3,
  }),
  MeshRenderer: s.object({}, { allowUnknown: true }),
  ModelRenderer: s.object({}, { allowUnknown: true }),
  PerspectiveCamera: s.object({
    fov: s.number({ default: 60 }),
    near: s.number({ default: 0.1 }),
    far: s.number({ default: 100 }),
    zoom: s.number({ default: 1 }),
  }),
  ActiveCamera: s.tag(),
  DirectionalLight: s.object({
    color: colorRgba,
    intensity: s.number({ default: 1 }),
  }),
  AmbientLight: s.object({
    color: colorRgba,
    intensity: s.number({ default: 1 }),
  }),
  PointLight: s.object({
    color: colorRgba,
    intensity: s.number({ default: 1 }),
    distance: s.number({ default: 0 }),
    decay: s.number({ default: 2 }),
  }),
  SpotLight: s.object({
    color: colorRgba,
    intensity: s.number({ default: 1 }),
    distance: s.number({ default: 0 }),
    angle: s.number({ default: Math.PI / 3 }),
    penumbra: s.number({ default: 0 }),
    decay: s.number({ default: 2 }),
    castShadow: s.boolean({ default: false }),
    showHelper: s.boolean({ default: false }),
  }),
  Background: s.object({
    color: colorRgb,
    intensity: s.number({ default: 1 }),
    blurriness: s.number({ default: 0 }),
  }),
} as const;

function createHarness() {
  const world = createWorld(registry);
  const hierarchy = new Hierarchy(world);
  return { world, hierarchy };
}

describe("entity templates", () => {
  it("defines the expected authoring templates", () => {
    expect(ENTITY_TEMPLATES.map((template) => template.id)).toEqual([
      "empty",
      "mesh",
      "model",
      "camera",
      "directional-light",
      "ambient-light",
      "point-light",
      "spot-light",
      "background",
    ]);
  });

  it("creates component payloads with required authoring components", () => {
    const mesh = getEntityTemplate("mesh");
    const camera = getEntityTemplate("camera");
    const background = getEntityTemplate("background");

    expect(mesh).toBeDefined();
    expect(camera).toBeDefined();
    expect(background).toBeDefined();
    expect(
      createEntityTemplateComponents(mesh!, { material, registry })
    ).toMatchObject({
      Meta: { name: "Mesh" },
      Transform3D: {
        position: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
      MeshRenderer: {
        geometry: { kind: "box", width: 1, height: 1, depth: 1 },
        material,
      },
    });
    expect(
      createEntityTemplateComponents(camera!, { material, registry })
    ).toMatchObject({
      Meta: { name: "Camera" },
      PerspectiveCamera: {
        fov: 60,
        near: 0.1,
        far: 100,
        zoom: 1,
      },
      ActiveCamera: true,
    });
    expect(
      createEntityTemplateComponents(background!, { material, registry })
    ).toMatchObject({
      Meta: { name: "Background" },
      Background: {
        color: [0, 0, 0],
        intensity: 1,
        blurriness: 0,
      },
    });
  });

  it("allocates fresh transform defaults for each template payload", () => {
    const empty = getEntityTemplate("empty")!;
    const first = createEntityTemplateComponents(empty, { material, registry });
    const second = createEntityTemplateComponents(empty, { material, registry });

    (first.Transform3D as { position: number[] }).position[0] = 42;

    expect((second.Transform3D as { position: number[] }).position).toEqual([
      0, 0, 0,
    ]);
  });

  it("applies template transform overrides", () => {
    const empty = getEntityTemplate("empty")!;

    expect(
      createEntityTemplateComponents(empty, {
        material,
        registry,
        transform: {
          position: [1, 2, 3],
          rotation: [0, 1, 0, 0],
          scale: [2, 2, 2],
        },
      })
    ).toMatchObject({
      Transform3D: {
        position: [1, 2, 3],
        rotation: [0, 1, 0, 0],
        scale: [2, 2, 2],
      },
    });
  });

  it("creates model asset templates from dragged glb payloads", () => {
    const input = modelAssetTemplateInputFromDraggedAsset({
      path: "models/robot.glb",
      uri: "asset:models-robot",
      sub: "node/RobotRoot",
      label: "RobotRoot",
      type: "glb",
    });

    expect(input).toEqual({
      uri: "asset:models-robot",
      sub: "node/RobotRoot",
      name: "RobotRoot",
    });
    expect(
      createEntityTemplateComponents(createModelAssetEntityTemplate(input!), {
        material,
        registry,
        transform: { position: [3, 0, -2] },
      })
    ).toMatchObject({
      Meta: { name: "RobotRoot" },
      Transform3D: { position: [3, 0, -2] },
      ModelRenderer: {
        asset: {
          kind: "asset",
          type: "glb",
          uri: "asset:models-robot",
          sub: "node/RobotRoot",
          options: {},
        },
      },
    });
    expect(
      modelAssetTemplateInputFromDraggedAsset({
        path: "materials/painted.material.json",
        uri: "asset:materials-painted",
        type: "material",
      })
    ).toBeNull();
  });

  it("creates root entities as one undoable command", () => {
    const { world, hierarchy } = createHarness();
    const mesh = getEntityTemplate("mesh")!;
    const command = createEntityTemplateCommand(
      world,
      hierarchy,
      mesh,
      { material, registry },
    );

    command?.execute();

    const entity = command?.getEntity();
    expect(entity).not.toBeNull();
    expect(hierarchy.getRoots()).toEqual([entity]);
    expect(world.getComponent(entity!, "Meta")).toEqual({ name: "Mesh" });
    expect(world.hasComponent(entity!, "MeshRenderer")).toBe(true);

    command?.undo();
    expect(world.isAlive(entity!)).toBe(false);
  });

  it("creates child entities under the requested parent", () => {
    const { world, hierarchy } = createHarness();
    const parent = world.createEntity();
    world.setComponent(parent, "Meta", { name: "Parent" });

    const childTemplate = getEntityTemplate("ambient-light")!;
    const command = createEntityTemplateCommand(
      world,
      hierarchy,
      childTemplate,
      { material, registry },
      { parent },
    );

    command?.execute();

    const child = command?.getEntity();
    expect(child).not.toBeNull();
    expect(hierarchy.getParent(child!)).toBe(parent);
    expect(world.getComponent(child!, "Meta")).toEqual({
      name: "Ambient Light",
    });
    expect(world.hasComponent(child!, "AmbientLight")).toBe(true);
  });

  it("clears previous active cameras when creating a camera template", () => {
    const { world, hierarchy } = createHarness();
    const existing = world.createEntity();
    world.setComponent(existing, "Meta", { name: "Existing Camera" });
    world.setComponent(existing, "PerspectiveCamera");
    world.setComponent(existing, "ActiveCamera");

    const command = createEntityTemplateCommand(
      world,
      hierarchy,
      getEntityTemplate("camera")!,
      { material, registry },
    );

    command?.execute();

    const created = command?.getEntity();
    expect(world.hasComponent(existing, "ActiveCamera")).toBe(false);
    expect(world.hasComponent(created!, "ActiveCamera")).toBe(true);

    command?.undo();
    expect(world.hasComponent(existing, "ActiveCamera")).toBe(true);
    expect(world.isAlive(created!)).toBe(false);
  });
});
