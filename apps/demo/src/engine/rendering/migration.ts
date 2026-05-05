import type {
  MeshRendererData,
  PrimitiveGeometryData,
} from "@fnayr/three-engine";

type ComponentMap = Record<string, unknown>;

const defaultGeometry: PrimitiveGeometryData = {
  kind: "box",
  width: 1,
  height: 1,
  depth: 1,
};

const defaultColor: [number, number, number, number] = [0.8, 0.8, 0.8, 1];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const readColor = (value: unknown): [number, number, number, number] => {
  if (
    Array.isArray(value) &&
    value.length === 4 &&
    value.every((item) => typeof item === "number")
  ) {
    return [value[0], value[1], value[2], value[3]];
  }
  return defaultColor;
};

export function legacyMeshVisualToMeshRenderer(
  value: unknown
): MeshRendererData | undefined {
  if (!isObject(value)) {
    return undefined;
  }

  return {
    geometry: (value.geometry as PrimitiveGeometryData | undefined) ?? defaultGeometry,
    material: {
      kind: "standard",
      color: readColor(value.color),
      roughness: 0.5,
      metalness: 0,
    },
    castShadow: false,
    receiveShadow: false,
  };
}

export function migrateLoadedComponents(
  components: ComponentMap,
  unknownComponents?: ComponentMap
): ComponentMap {
  const migrated: ComponentMap = { ...components };
  if (migrated.MeshRenderer !== undefined) {
    return migrated;
  }

  const legacyMesh = unknownComponents?.MeshVisual ?? components.MeshVisual;
  const meshRenderer = legacyMeshVisualToMeshRenderer(legacyMesh);
  if (meshRenderer) {
    migrated.MeshRenderer = meshRenderer;
  }
  delete migrated.MeshVisual;
  return migrated;
}
