import type {
  MeshRendererData,
  PrimitiveGeometryData,
  TextureAssetRefData,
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

const readTextureRef = (value: unknown): TextureAssetRefData | undefined => {
  if (!isObject(value)) {
    return undefined;
  }
  if (value.type !== "texture" || typeof value.uri !== "string" || !value.uri) {
    return undefined;
  }

  const texture: TextureAssetRefData = {
    kind: "asset",
    type: "texture",
    uri: value.uri,
  };
  if (typeof value.sub === "string") {
    texture.sub = value.sub;
  }
  if (isObject(value.options)) {
    texture.options = value.options;
  }
  return texture;
};

export function legacyMeshVisualToMeshRenderer(
  value: unknown
): MeshRendererData | undefined {
  if (!isObject(value)) {
    return undefined;
  }

  const baseColorTexture = readTextureRef(value.texture);

  return {
    geometry: (value.geometry as PrimitiveGeometryData | undefined) ?? defaultGeometry,
    material: {
      kind: "standard",
      color: readColor(value.color),
      roughness: 0.5,
      metalness: 0,
      ...(baseColorTexture ? { baseColorTexture } : {}),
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
