import { Matrix4, Quaternion, Vector3 } from "three";

export type GltfSubAssetKind =
  | "scene"
  | "node"
  | "mesh"
  | "material"
  | "animation"
  | "camera"
  | "skin"
  | "texture"
  | "image";

export type GltfSubAsset = {
  id: string;
  kind: GltfSubAssetKind;
  index: number;
  label: string;
  name?: string;
  children?: number[];
  nodes?: number[];
  mesh?: number;
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
  material?: number;
  materialIndices?: number[];
  camera?: number;
  cameraType?: string;
  skin?: number;
  source?: number;
  uri?: string;
  mimeType?: string;
  primitiveCount?: number;
  channelCount?: number;
  samplerCount?: number;
  jointCount?: number;
};

export type GltfManifestIndex = {
  version: 1;
  source: "glb" | "gltf";
  asset: {
    version?: string;
    generator?: string;
    copyright?: string;
  };
  defaultScene?: number;
  counts: Record<GltfSubAssetKind, number>;
  subAssets: GltfSubAsset[];
};

const GLB_MAGIC = 0x46546c67;
const GLB_VERSION = 2;
const GLB_JSON_CHUNK = 0x4e4f534a;

type GltfJson = {
  asset?: {
    version?: unknown;
    generator?: unknown;
    copyright?: unknown;
  };
  scene?: unknown;
  scenes?: unknown[];
  nodes?: unknown[];
  meshes?: unknown[];
  materials?: unknown[];
  animations?: unknown[];
  cameras?: unknown[];
  skins?: unknown[];
  textures?: unknown[];
  images?: unknown[];
};

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) ? value : undefined;
}

function asNumberArray(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const values = value.filter(
    (item): item is number => typeof item === "number" && Number.isInteger(item)
  );
  return values.length > 0 ? values : undefined;
}

function isFiniteNumberTuple(value: unknown, length: number): value is number[] {
  if (!Array.isArray(value) || value.length !== length) {
    return false;
  }
  return value.every((item) => typeof item === "number" && Number.isFinite(item));
}

function asVec3(value: unknown): [number, number, number] | undefined {
  return isFiniteNumberTuple(value, 3)
    ? [value[0]!, value[1]!, value[2]!]
    : undefined;
}

function asQuat(value: unknown): [number, number, number, number] | undefined {
  return isFiniteNumberTuple(value, 4)
    ? [value[0]!, value[1]!, value[2]!, value[3]!]
    : undefined;
}

function asMat4(value: unknown): number[] | undefined {
  return isFiniteNumberTuple(value, 16) ? value : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function labelFor(kind: GltfSubAssetKind, index: number, name?: string): string {
  return name ?? `${kind} ${index}`;
}

type SubAssetIdRegistry = {
  ids: Set<string>;
  names: Map<string, number>;
};

function reserveSubAssetId(id: string, registry: SubAssetIdRegistry): string {
  registry.ids.add(id);
  return id;
}

function numericSubAssetId(
  kind: GltfSubAssetKind,
  index: number,
  registry: SubAssetIdRegistry
): string {
  const base = `${kind}/${index}`;
  if (!registry.ids.has(base)) {
    return reserveSubAssetId(base, registry);
  }

  let suffix = 2;
  while (registry.ids.has(`${base}-${suffix}`)) {
    suffix++;
  }
  return reserveSubAssetId(`${base}-${suffix}`, registry);
}

function uniqueSubAssetId(
  kind: GltfSubAssetKind,
  index: number,
  name: string | undefined,
  registry: SubAssetIdRegistry
): string {
  if (!name) {
    return numericSubAssetId(kind, index, registry);
  }

  const encodedName = encodeURIComponent(name);
  if (!encodedName || /^\d+$/.test(encodedName)) {
    return numericSubAssetId(kind, index, registry);
  }

  const nameKey = `${kind}/${encodedName}`;
  const occurrence = (registry.names.get(nameKey) ?? 0) + 1;
  registry.names.set(nameKey, occurrence);
  const id = occurrence === 1 ? nameKey : `${nameKey}-${occurrence}`;
  if (!registry.ids.has(id)) {
    return reserveSubAssetId(id, registry);
  }

  return numericSubAssetId(kind, index, registry);
}

function subAsset(
  kind: GltfSubAssetKind,
  index: number,
  value: unknown,
  registry: SubAssetIdRegistry,
  extra: Omit<GltfSubAsset, "id" | "kind" | "index" | "label" | "name"> = {}
): GltfSubAsset {
  const record = asRecord(value);
  const name = asString(record.name);
  return {
    id: uniqueSubAssetId(kind, index, name, registry),
    kind,
    index,
    label: labelFor(kind, index, name),
    ...(name ? { name } : {}),
    ...extra,
  };
}

function assetHeader(gltf: GltfJson): GltfManifestIndex["asset"] {
  const asset = asRecord(gltf.asset);
  const header: GltfManifestIndex["asset"] = {};
  const version = asString(asset.version);
  const generator = asString(asset.generator);
  const copyright = asString(asset.copyright);
  if (version) header.version = version;
  if (generator) header.generator = generator;
  if (copyright) header.copyright = copyright;
  return header;
}

function materialIndicesForMesh(mesh: unknown): number[] | undefined {
  const primitives = asArray(asRecord(mesh).primitives);
  const materials = primitives
    .map((primitive) => asNumber(asRecord(primitive).material))
    .filter((material): material is number => material !== undefined);
  return materials.length > 0 ? Array.from(new Set(materials)) : undefined;
}

function transformForNode(
  record: Record<string, unknown>
): Pick<GltfSubAsset, "translation" | "rotation" | "scale"> {
  const matrix = asMat4(record.matrix);
  const decomposed: Pick<GltfSubAsset, "translation" | "rotation" | "scale"> =
    matrix
      ? (() => {
          const position = new Vector3();
          const rotation = new Quaternion();
          const scale = new Vector3();
          new Matrix4().fromArray(matrix).decompose(position, rotation, scale);
          return {
            translation: [position.x, position.y, position.z] as [
              number,
              number,
              number,
            ],
            rotation: [rotation.x, rotation.y, rotation.z, rotation.w] as [
              number,
              number,
              number,
              number,
            ],
            scale: [scale.x, scale.y, scale.z] as [number, number, number],
          };
        })()
      : {};
  const translation = asVec3(record.translation);
  const rotation = asQuat(record.rotation);
  const scale = asVec3(record.scale);
  return {
    ...(decomposed.translation ? { translation: decomposed.translation } : {}),
    ...(decomposed.rotation ? { rotation: decomposed.rotation } : {}),
    ...(decomposed.scale ? { scale: decomposed.scale } : {}),
    ...(translation ? { translation } : {}),
    ...(rotation ? { rotation } : {}),
    ...(scale ? { scale } : {}),
  };
}

export function indexGltfJson(
  input: unknown,
  source: "glb" | "gltf" = "gltf"
): GltfManifestIndex {
  const gltf = asRecord(input) as GltfJson;
  const scenes = asArray(gltf.scenes);
  const nodes = asArray(gltf.nodes);
  const meshes = asArray(gltf.meshes);
  const materials = asArray(gltf.materials);
  const animations = asArray(gltf.animations);
  const cameras = asArray(gltf.cameras);
  const skins = asArray(gltf.skins);
  const textures = asArray(gltf.textures);
  const images = asArray(gltf.images);

  const subAssets: GltfSubAsset[] = [];
  const subAssetIdRegistry: SubAssetIdRegistry = {
    ids: new Set(),
    names: new Map(),
  };

  scenes.forEach((scene, index) => {
    subAssets.push(
      subAsset("scene", index, scene, subAssetIdRegistry, {
        nodes: asNumberArray(asRecord(scene).nodes),
      })
    );
  });

  nodes.forEach((node, index) => {
    const record = asRecord(node);
    subAssets.push(
      subAsset("node", index, node, subAssetIdRegistry, {
        children: asNumberArray(record.children),
        mesh: asNumber(record.mesh),
        ...transformForNode(record),
        camera: asNumber(record.camera),
        skin: asNumber(record.skin),
      })
    );
  });

  meshes.forEach((mesh, index) => {
    const primitives = asArray(asRecord(mesh).primitives);
    subAssets.push(
      subAsset("mesh", index, mesh, subAssetIdRegistry, {
        primitiveCount: primitives.length,
        materialIndices: materialIndicesForMesh(mesh),
      })
    );
  });

  materials.forEach((material, index) => {
    subAssets.push(subAsset("material", index, material, subAssetIdRegistry));
  });

  animations.forEach((animation, index) => {
    const record = asRecord(animation);
    subAssets.push(
      subAsset("animation", index, animation, subAssetIdRegistry, {
        channelCount: asArray(record.channels).length,
        samplerCount: asArray(record.samplers).length,
      })
    );
  });

  cameras.forEach((camera, index) => {
    const record = asRecord(camera);
    subAssets.push(
      subAsset("camera", index, camera, subAssetIdRegistry, {
        camera: index,
        cameraType: asString(record.type),
      })
    );
  });

  skins.forEach((skin, index) => {
    const joints = asNumberArray(asRecord(skin).joints);
    subAssets.push(
      subAsset("skin", index, skin, subAssetIdRegistry, {
        jointCount: joints?.length ?? 0,
      })
    );
  });

  textures.forEach((texture, index) => {
    subAssets.push(
      subAsset("texture", index, texture, subAssetIdRegistry, {
        source: asNumber(asRecord(texture).source),
      })
    );
  });

  images.forEach((image, index) => {
    const record = asRecord(image);
    subAssets.push(
      subAsset("image", index, image, subAssetIdRegistry, {
        uri: asString(record.uri),
        mimeType: asString(record.mimeType),
      })
    );
  });

  const result: GltfManifestIndex = {
    version: 1,
    source,
    asset: assetHeader(gltf),
    counts: {
      scene: scenes.length,
      node: nodes.length,
      mesh: meshes.length,
      material: materials.length,
      animation: animations.length,
      camera: cameras.length,
      skin: skins.length,
      texture: textures.length,
      image: images.length,
    },
    subAssets,
  };

  const defaultScene = asNumber(gltf.scene);
  if (defaultScene !== undefined) {
    result.defaultScene = defaultScene;
  }

  return result;
}

export function readGlbJson(buffer: ArrayBuffer): unknown {
  const view = new DataView(buffer);
  if (view.byteLength < 20) {
    throw new Error("GLB is too small");
  }

  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  const declaredLength = view.getUint32(8, true);
  if (magic !== GLB_MAGIC) {
    throw new Error("Invalid GLB magic");
  }
  if (version !== GLB_VERSION) {
    throw new Error(`Unsupported GLB version ${version}`);
  }
  if (declaredLength > view.byteLength) {
    throw new Error("GLB length exceeds buffer length");
  }

  let offset = 12;
  while (offset + 8 <= declaredLength) {
    const chunkLength = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const dataOffset = offset + 8;
    const dataEnd = dataOffset + chunkLength;
    if (dataEnd > declaredLength) {
      throw new Error("GLB chunk length exceeds declared file length");
    }
    if (chunkType === GLB_JSON_CHUNK) {
      const bytes = new Uint8Array(buffer, dataOffset, chunkLength);
      const text = new TextDecoder().decode(bytes).trim();
      return JSON.parse(text);
    }
    offset = dataEnd;
  }

  throw new Error("GLB JSON chunk not found");
}

export async function indexGltfFile(
  file: File
): Promise<GltfManifestIndex | undefined> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".glb")) {
    return indexGltfJson(readGlbJson(await file.arrayBuffer()), "glb");
  }
  if (name.endsWith(".gltf")) {
    return indexGltfJson(JSON.parse(await file.text()), "gltf");
  }
  return undefined;
}
