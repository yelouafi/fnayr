import type {
  MeshRendererData,
  ModelRendererData,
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
    geometry:
      (value.geometry as PrimitiveGeometryData | undefined) ?? defaultGeometry,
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

export function legacyModelVisualToModelRenderer(
  value: unknown
): ModelRendererData | undefined {
  if (!isObject(value) || !isObject(value.asset)) {
    return undefined;
  }
  if (value.asset.type !== "glb" || typeof value.asset.uri !== "string") {
    return undefined;
  }

  const asset: ModelRendererData["asset"] = {
    kind: "asset",
    type: "glb",
    uri: value.asset.uri,
  };
  if (typeof value.asset.sub === "string") {
    asset.sub = value.asset.sub;
  }
  if (isObject(value.asset.options)) {
    asset.options = value.asset.options;
  }

  return { asset };
}

export function migrateLoadedComponents(
  components: ComponentMap,
  unknownComponents?: ComponentMap
): ComponentMap {
  const migrated: ComponentMap = { ...components };

  if (migrated.MeshRenderer === undefined) {
    const legacyMesh = unknownComponents?.MeshVisual ?? components.MeshVisual;
    const meshRenderer = legacyMeshVisualToMeshRenderer(legacyMesh);
    if (meshRenderer) {
      migrated.MeshRenderer = meshRenderer;
    }
  }

  if (migrated.ModelRenderer === undefined) {
    const legacyModel = unknownComponents?.ModelVisual ?? components.ModelVisual;
    const modelRenderer = legacyModelVisualToModelRenderer(legacyModel);
    if (modelRenderer) {
      migrated.ModelRenderer = modelRenderer;
    }
  }

  delete migrated.MeshVisual;
  delete migrated.ModelVisual;
  return migrated;
}
