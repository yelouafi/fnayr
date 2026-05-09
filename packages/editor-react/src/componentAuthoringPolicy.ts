import type {
  ComponentRegistry,
  SchemaLike,
  TaggedUnionSchema,
} from "@fnayr/ecs";

export type ComponentAuthoringPolicy = {
  label: string;
  group: string;
  addable: boolean;
  removable: boolean;
  exclusiveGroup?: string;
  order: number;
};

export type ComponentAddOption = {
  type: string;
  value: string;
  label: string;
  group: string;
  variant?: string;
};

export type ComponentAddOptionGroup = {
  label: string;
  options: ComponentAddOption[];
};

const groupOrder = new Map([
  ["Core", 0],
  ["Rendering", 1],
  ["Lighting", 2],
  ["Camera", 3],
  ["Behavior", 4],
  ["Other", 99],
]);

const componentPolicies: Record<string, Partial<ComponentAuthoringPolicy>> = {
  Meta: {
    label: "Name",
    group: "Core",
    removable: false,
    order: 0,
  },
  Transform3D: {
    label: "Transform",
    group: "Core",
    removable: false,
    order: 1,
  },
  MeshRenderer: {
    label: "Mesh Renderer",
    group: "Rendering",
    exclusiveGroup: "renderer",
    order: 10,
  },
  ModelRenderer: {
    label: "Model Renderer",
    group: "Rendering",
    exclusiveGroup: "renderer",
    order: 11,
  },
  Background: {
    label: "Background",
    group: "Rendering",
    exclusiveGroup: "environment",
    order: 20,
  },
  DirectionalLight: {
    label: "Directional Light",
    group: "Lighting",
    exclusiveGroup: "light",
    order: 30,
  },
  AmbientLight: {
    label: "Ambient Light",
    group: "Lighting",
    exclusiveGroup: "light",
    order: 31,
  },
  PointLight: {
    label: "Point Light",
    group: "Lighting",
    exclusiveGroup: "light",
    order: 32,
  },
  SpotLight: {
    label: "Spot Light",
    group: "Lighting",
    exclusiveGroup: "light",
    order: 33,
  },
  PerspectiveCamera: {
    label: "Perspective Camera",
    group: "Camera",
    exclusiveGroup: "camera",
    order: 40,
  },
  OrthographicCamera: {
    label: "Orthographic Camera",
    group: "Camera",
    exclusiveGroup: "camera",
    order: 41,
  },
  ActiveCamera: {
    label: "Active Camera",
    group: "Camera",
    order: 42,
  },
  Spin: {
    label: "Spin",
    group: "Behavior",
    order: 50,
  },
};

function defaultPolicy(type: string): ComponentAuthoringPolicy {
  return {
    label: type,
    group: "Other",
    addable: true,
    removable: true,
    order: 1_000,
  };
}

export function getComponentAuthoringPolicy(
  type: string
): ComponentAuthoringPolicy {
  return {
    ...defaultPolicy(type),
    ...componentPolicies[type],
  };
}

export function isComponentRemovable(type: string): boolean {
  return getComponentAuthoringPolicy(type).removable;
}

export function canAddComponentType<R extends ComponentRegistry>(
  registry: R,
  existingComponents: Iterable<string>,
  type: string
): boolean {
  if (!(type in registry)) {
    return false;
  }

  const existing = new Set(existingComponents);
  if (existing.has(type)) {
    return false;
  }

  const policy = getComponentAuthoringPolicy(type);
  if (!policy.addable) {
    return false;
  }

  if (!policy.exclusiveGroup) {
    return true;
  }

  for (const existingType of existing) {
    if (
      getComponentAuthoringPolicy(existingType).exclusiveGroup ===
      policy.exclusiveGroup
    ) {
      return false;
    }
  }

  return true;
}

function optionsForType({
  type,
  schema,
  policy,
}: {
  type: string;
  schema: SchemaLike;
  policy: ComponentAuthoringPolicy;
}): ComponentAddOption[] {
  if (schema.type !== "taggedUnion") {
    return [
      {
        type,
        value: type,
        label: policy.label,
        group: policy.group,
      },
    ];
  }

  const taggedUnion = schema as TaggedUnionSchema;
  return Object.keys(taggedUnion.variants).map((variant) => ({
    type,
    value: `${type}::${variant}`,
    label: `${policy.label}: ${variant}`,
    group: policy.group,
    variant,
  }));
}

export function getComponentAddOptionGroups<R extends ComponentRegistry>(
  registry: R,
  existingComponents: Iterable<string>
): ComponentAddOptionGroup[] {
  const groups = new Map<string, ComponentAddOption[]>();

  for (const [type, schema] of Object.entries(registry)) {
    if (!canAddComponentType(registry, existingComponents, type)) {
      continue;
    }

    const policy = getComponentAuthoringPolicy(type);
    const options = optionsForType({
      type,
      schema: schema as SchemaLike,
      policy,
    });
    const group = groups.get(policy.group) ?? [];
    group.push(...options);
    groups.set(policy.group, group);
  }

  return Array.from(groups.entries())
    .map(([label, options]) => ({
      label,
      options: options.sort((left, right) => {
        const leftPolicy = getComponentAuthoringPolicy(left.type);
        const rightPolicy = getComponentAuthoringPolicy(right.type);
        return (
          leftPolicy.order - rightPolicy.order ||
          left.label.localeCompare(right.label)
        );
      }),
    }))
    .sort(
      (left, right) =>
        (groupOrder.get(left.label) ?? groupOrder.get("Other")!) -
          (groupOrder.get(right.label) ?? groupOrder.get("Other")!) ||
        left.label.localeCompare(right.label)
    );
}
