import * as THREE from "three";
import {
  defineSchema,
  materialize,
  s,
  type InferSchema,
  type MaterializeResult,
} from "@fnayr/ecs";
import { StandardMaterial } from "./components";
import type {
  MaterialAssetRefData,
  MaterialGraphData,
  StandardMaterialData,
} from "./components";

export type MaterialResolver =
  | ((ref: MaterialAssetRefData) => StandardMaterialData | undefined)
  | {
      resolveMaterial(ref: MaterialAssetRefData): StandardMaterialData | undefined;
    }
  | {
      getMaterial(ref: MaterialAssetRefData): StandardMaterialData | undefined;
    }
  | {
      get(uri: string, sub?: string): StandardMaterialData | undefined;
    };

export const MaterialAssetSchema = defineSchema(
  s.object({
    material: { ...StandardMaterial, required: true },
  })
);

export type MaterialAsset = InferSchema<typeof MaterialAssetSchema>;

export const defaultStandardMaterial: StandardMaterialData = {
  kind: "standard",
  color: [0.8, 0.8, 0.8, 1],
  roughness: 0.5,
  metalness: 0,
};

export const standardMaterialTextureSlots = {
  "material.baseColorTexture": {
    dataKey: "baseColorTexture",
    materialKey: "map",
  },
  "material.normalTexture": {
    dataKey: "normalTexture",
    materialKey: "normalMap",
  },
  "material.roughnessTexture": {
    dataKey: "roughnessTexture",
    materialKey: "roughnessMap",
  },
  "material.metalnessTexture": {
    dataKey: "metalnessTexture",
    materialKey: "metalnessMap",
  },
  "material.emissiveTexture": {
    dataKey: "emissiveTexture",
    materialKey: "emissiveMap",
  },
} as const;

export type StandardMaterialTexturePath =
  keyof typeof standardMaterialTextureSlots;

export type StandardMaterialTextureMaterialKey =
  (typeof standardMaterialTextureSlots)[StandardMaterialTexturePath]["materialKey"];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function cloneStandardMaterialData(
  material: StandardMaterialData = defaultStandardMaterial
): StandardMaterialData {
  const clone: StandardMaterialData = {
    ...material,
    color: [...material.color],
  };

  for (const { dataKey } of Object.values(standardMaterialTextureSlots)) {
    const texture = material[dataKey];
    if (texture) {
      (clone as Record<string, unknown>)[dataKey] = { ...texture };
    }
  }

  return clone;
}

export function createDefaultMaterialAsset(): MaterialAsset {
  return {
    material: cloneStandardMaterialData(defaultStandardMaterial),
  };
}

export function materializeMaterialAsset(
  input: unknown
): MaterializeResult<typeof MaterialAssetSchema> {
  return materialize(MaterialAssetSchema, input);
}

export function stringifyMaterialAsset(asset: MaterialAsset): string {
  return `${JSON.stringify(asset, null, 2)}\n`;
}

export function isStandardMaterialData(
  material: unknown
): material is StandardMaterialData {
  return isObject(material) && material.kind === "standard";
}

export function isMaterialAssetRefData(
  material: unknown
): material is MaterialAssetRefData {
  return (
    isObject(material) &&
    material.kind === "material" &&
    material.type === "material" &&
    typeof material.uri === "string"
  );
}

export function isMaterialAsset(asset: unknown): asset is MaterialAsset {
  return isObject(asset) && isStandardMaterialData(asset.material);
}

function callMaterialResolver(
  resolver: MaterialResolver | undefined,
  ref: MaterialAssetRefData
): StandardMaterialData | undefined {
  if (!resolver) {
    return undefined;
  }
  if (typeof resolver === "function") {
    return resolver(ref);
  }
  if ("resolveMaterial" in resolver) {
    return resolver.resolveMaterial(ref);
  }
  if ("getMaterial" in resolver) {
    return resolver.getMaterial(ref);
  }
  return resolver.get(ref.uri, ref.sub);
}

export function resolveMaterialGraph(
  material: MaterialGraphData | undefined,
  resolver?: MaterialResolver
): StandardMaterialData {
  if (isStandardMaterialData(material)) {
    return material;
  }
  if (isMaterialAssetRefData(material)) {
    return (
      callMaterialResolver(resolver, material) ??
      cloneStandardMaterialData(defaultStandardMaterial)
    );
  }
  return cloneStandardMaterialData(defaultStandardMaterial);
}

export function resolveMaterialGraphIfAvailable(
  material: MaterialGraphData | undefined,
  resolver?: MaterialResolver
): StandardMaterialData | undefined {
  if (isStandardMaterialData(material)) {
    return material;
  }
  if (isMaterialAssetRefData(material)) {
    return callMaterialResolver(resolver, material);
  }
  return cloneStandardMaterialData(defaultStandardMaterial);
}

export function createStandardMaterial(
  material: StandardMaterialData = defaultStandardMaterial
): THREE.MeshStandardMaterial {
  const color = material.color;
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color[0], color[1], color[2]),
    opacity: color[3],
    transparent: color[3] < 1,
    roughness: material.roughness,
    metalness: material.metalness,
  });
}

export function getStandardMaterialTextureSlot(
  pathKey: string
): (typeof standardMaterialTextureSlots)[StandardMaterialTexturePath] | undefined {
  return standardMaterialTextureSlots[pathKey as StandardMaterialTexturePath];
}

export function clearStandardMaterialTexture(
  target: THREE.MeshStandardMaterial,
  materialKey: StandardMaterialTextureMaterialKey
): void {
  const texture = target[materialKey];
  if (!texture) {
    return;
  }
  texture.dispose();
  target[materialKey] = null;
  target.needsUpdate = true;
}

export function applyStandardMaterial(
  target: THREE.Material | THREE.Material[],
  material: StandardMaterialData = defaultStandardMaterial
): THREE.MeshStandardMaterial {
  if (Array.isArray(target)) {
    target.forEach((entry) => entry.dispose());
    return createStandardMaterial(material);
  }
  if (!(target instanceof THREE.MeshStandardMaterial)) {
    target.dispose();
    return createStandardMaterial(material);
  }
  const color = material.color;
  target.color.setRGB(color[0], color[1], color[2]);
  target.opacity = color[3];
  const nextTransparent = color[3] < 1;
  if (target.transparent !== nextTransparent) {
    target.transparent = nextTransparent;
    target.needsUpdate = true;
  }
  target.roughness = material.roughness;
  target.metalness = material.metalness;
  for (const { dataKey, materialKey } of Object.values(
    standardMaterialTextureSlots
  )) {
    if (!material[dataKey]) {
      clearStandardMaterialTexture(target, materialKey);
    }
  }
  return target;
}

export function createMaterial(
  material?: MaterialGraphData,
  resolver?: MaterialResolver
): THREE.MeshStandardMaterial {
  return createStandardMaterial(resolveMaterialGraph(material, resolver));
}

export function applyMaterial(
  target: THREE.Material | THREE.Material[],
  material?: MaterialGraphData,
  resolver?: MaterialResolver
): THREE.MeshStandardMaterial {
  const resolved = resolveMaterialGraphIfAvailable(material, resolver);
  if (resolved) {
    return applyStandardMaterial(target, resolved);
  }
  if (Array.isArray(target)) {
    target.forEach((entry) => entry.dispose());
    return createStandardMaterial();
  }
  if (target instanceof THREE.MeshStandardMaterial) {
    return target;
  }
  target.dispose();
  return createStandardMaterial();
}
