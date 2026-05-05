import * as THREE from "three";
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

export const defaultStandardMaterial: StandardMaterialData = {
  kind: "standard",
  color: [0.8, 0.8, 0.8, 1],
  roughness: 0.5,
  metalness: 0,
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function cloneStandardMaterialData(
  material: StandardMaterialData = defaultStandardMaterial
): StandardMaterialData {
  return {
    ...material,
    color: [...material.color],
    ...(material.baseColorTexture
      ? { baseColorTexture: { ...material.baseColorTexture } }
      : {}),
  };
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
    typeof material.uri === "string"
  );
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

function clearBaseColorMap(target: THREE.MeshStandardMaterial): void {
  if (!target.map) {
    return;
  }
  target.map.dispose();
  target.map = null;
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
  if (!material.baseColorTexture) {
    clearBaseColorMap(target);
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
  return applyStandardMaterial(target, resolveMaterialGraph(material, resolver));
}
