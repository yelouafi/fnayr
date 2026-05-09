import type {
  ComponentRegistry,
  ComponentType,
  EcsWorld,
  Hierarchy,
  SchemaLike,
} from "@fnayr/ecs";
import { getDefault } from "@fnayr/ecs";
import type { MaterialGraphData } from "@fnayr/three-engine";
import {
  createChildEntityCommand,
  createEntityCommand,
  createRemoveComponentCommand,
  type EntityCommandInput,
  type EditorCommand,
} from "@fnayr/editor-core";
import {
  droppedAssetEntityName,
  inferAssetType,
  isTypeCompatible,
  type DraggedAssetPayload,
} from "@fnayr/editor-assets";

export type EntityTemplateId =
  | "empty"
  | "mesh"
  | "model"
  | "camera"
  | "directional-light"
  | "ambient-light"
  | "point-light"
  | "spot-light"
  | "background";

export type EntityTemplateGroup =
  | "Basic"
  | "Rendering"
  | "Lighting"
  | "Camera";

type Vec3 = [number, number, number];
type Quat = [number, number, number, number];

export type EntityTemplateTransform = {
  position?: Vec3;
  rotation?: Quat;
  scale?: Vec3;
};

export type EntityTemplateContext<R extends ComponentRegistry = ComponentRegistry> = {
  material: MaterialGraphData;
  registry?: R;
  transform?: EntityTemplateTransform;
};

export type EntityTemplateSpec<R extends ComponentRegistry = ComponentRegistry> = {
  id: EntityTemplateId;
  label: string;
  name: string;
  group: EntityTemplateGroup;
  order: number;
  components: (context: EntityTemplateContext<R>) => Record<string, unknown>;
};

export type EntityTemplateCommand = EditorCommand & {
  getEntity: () => number | null;
};

export type EntityTemplateCommandOptions = {
  parent?: number;
  label?: string;
};

export type ModelAssetTemplateInput = {
  uri: string;
  sub?: string;
  name?: string;
};

function cloneTuple<T extends readonly number[]>(value: T): number[] {
  return [...value];
}

function createDefaultTransform3D(
  transform: EntityTemplateTransform = {}
): Record<string, number[]> {
  return {
    position: cloneTuple(transform.position ?? [0, 0, 0]),
    rotation: cloneTuple(transform.rotation ?? [0, 0, 0, 1]),
    scale: cloneTuple(transform.scale ?? [1, 1, 1]),
  };
}

const activeCameraType = "ActiveCamera";

function defaultComponentData<R extends ComponentRegistry>(
  context: EntityTemplateContext<R>,
  type: string,
  fallback: unknown
): unknown {
  const registry = context.registry;
  if (registry === undefined || !(type in registry)) {
    return fallback;
  }

  return getDefault(registry[type as keyof R] as SchemaLike);
}

function toEntityCommandComponents<R extends ComponentRegistry>(
  components: Record<string, unknown>
): EntityCommandInput<R>["components"] {
  return components as EntityCommandInput<R>["components"];
}

export const EMPTY_ENTITY_TEMPLATE: EntityTemplateSpec = {
  id: "empty",
  label: "Empty",
  name: "Entity",
  group: "Basic",
  order: 0,
  components: () => ({}),
};

export const ENTITY_TEMPLATES: EntityTemplateSpec[] = [
  EMPTY_ENTITY_TEMPLATE,
  {
    id: "mesh",
    label: "Mesh",
    name: "Mesh",
    group: "Rendering",
    order: 10,
    components: ({ material }) => ({
      MeshRenderer: {
        geometry: { kind: "box", width: 1, height: 1, depth: 1 },
        material,
        castShadow: false,
        receiveShadow: false,
      },
    }),
  },
  {
    id: "model",
    label: "Model",
    name: "Model",
    group: "Rendering",
    order: 11,
    components: () => ({
      ModelRenderer: {
        asset: { kind: "asset", type: "glb", uri: "" },
      },
    }),
  },
  {
    id: "camera",
    label: "Camera",
    name: "Camera",
    group: "Camera",
    order: 20,
    components: (context) => ({
      PerspectiveCamera: defaultComponentData(context, "PerspectiveCamera", {
        fov: 60,
        near: 0.1,
        far: 100,
        zoom: 1,
      }),
      ActiveCamera: true,
    }),
  },
  {
    id: "directional-light",
    label: "Directional Light",
    name: "Directional Light",
    group: "Lighting",
    order: 30,
    components: (context) => ({
      DirectionalLight: defaultComponentData(context, "DirectionalLight", {
        color: [1, 1, 1, 1],
        intensity: 1,
      }),
    }),
  },
  {
    id: "ambient-light",
    label: "Ambient Light",
    name: "Ambient Light",
    group: "Lighting",
    order: 31,
    components: (context) => ({
      AmbientLight: defaultComponentData(context, "AmbientLight", {
        color: [1, 1, 1, 1],
        intensity: 1,
      }),
    }),
  },
  {
    id: "point-light",
    label: "Point Light",
    name: "Point Light",
    group: "Lighting",
    order: 32,
    components: (context) => ({
      PointLight: defaultComponentData(context, "PointLight", {
        color: [1, 1, 1, 1],
        intensity: 1,
        distance: 0,
        decay: 2,
      }),
    }),
  },
  {
    id: "spot-light",
    label: "Spot Light",
    name: "Spot Light",
    group: "Lighting",
    order: 33,
    components: (context) => ({
      SpotLight: defaultComponentData(context, "SpotLight", {
        color: [1, 1, 1, 1],
        intensity: 1,
        distance: 0,
        angle: Math.PI / 3,
        penumbra: 0,
        decay: 2,
        castShadow: false,
        showHelper: false,
      }),
    }),
  },
  {
    id: "background",
    label: "Background",
    name: "Background",
    group: "Rendering",
    order: 40,
    components: (context) => ({
      Background: defaultComponentData(context, "Background", {
        color: [0.02, 0.02, 0.025],
        intensity: 1,
        blurriness: 0,
      }),
    }),
  },
];

export function getEntityTemplate(
  id: EntityTemplateId
): EntityTemplateSpec | undefined {
  return ENTITY_TEMPLATES.find((template) => template.id === id);
}

export function createEntityTemplateComponents<R extends ComponentRegistry>(
  template: EntityTemplateSpec<R>,
  context: EntityTemplateContext<R>
): Record<string, unknown> {
  return {
    Meta: { name: template.name },
    Transform3D: createDefaultTransform3D(context.transform),
    ...template.components(context),
  };
}

export function createModelAssetEntityTemplate(
  input: ModelAssetTemplateInput
): EntityTemplateSpec {
  const name = input.name?.trim() || "Model";
  return {
    id: "model",
    label: "Model",
    name,
    group: "Rendering",
    order: 11,
    components: () => ({
      ModelRenderer: {
        asset: {
          kind: "asset",
          type: "glb",
          uri: input.uri,
          sub: input.sub ?? "",
          options: {},
        },
      },
    }),
  };
}

export function modelAssetTemplateInputFromDraggedAsset(
  payload: DraggedAssetPayload
): ModelAssetTemplateInput | null {
  const uri = payload.uri ?? payload.path ?? "";
  if (!uri) {
    return null;
  }

  const inferredType =
    payload.type ?? (payload.path ? inferAssetType(payload.path) : null);
  if (!isTypeCompatible("glb", inferredType)) {
    return null;
  }

  return {
    uri,
    sub: payload.sub ?? "",
    name: droppedAssetEntityName(payload, "Model"),
  };
}

function createsActiveCamera(components: Record<string, unknown>): boolean {
  return activeCameraType in components;
}

function createActiveCameraCleanupCommands<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  components: Record<string, unknown>
): EditorCommand[] {
  if (!createsActiveCamera(components) || !(activeCameraType in world.registry)) {
    return [];
  }

  return Array.from(world.entities())
    .filter((entity) =>
      world.hasComponent(entity, activeCameraType as ComponentType<R>)
    )
    .map((entity) =>
      createRemoveComponentCommand(
        world,
        entity,
        activeCameraType as ComponentType<R>
      )
    )
    .filter((command): command is EditorCommand => command !== null);
}

export function createEntityTemplateCommand<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  hierarchy: Hierarchy<R>,
  template: EntityTemplateSpec<R>,
  context: EntityTemplateContext<R>,
  options: EntityTemplateCommandOptions = {}
): EntityTemplateCommand | null {
  const components = createEntityTemplateComponents(template, context);
  const commandComponents = toEntityCommandComponents<R>(components);
  const label = options.label ?? `Create ${template.label}`;
  const createCommand =
    options.parent === undefined
      ? createEntityCommand(world, { label, components: commandComponents })
      : createChildEntityCommand(world, hierarchy, options.parent, {
          label,
          components: commandComponents,
        });

  if (!createCommand) {
    return null;
  }

  const beforeCreateCommands = createActiveCameraCleanupCommands(
    world,
    components
  );

  return {
    label,
    getEntity: createCommand.getEntity,
    execute: () => {
      for (const command of beforeCreateCommands) {
        command.execute();
      }
      createCommand.execute();
    },
    undo: () => {
      createCommand.undo();
      for (let index = beforeCreateCommands.length - 1; index >= 0; index--) {
        beforeCreateCommands[index]!.undo();
      }
    },
  };
}
