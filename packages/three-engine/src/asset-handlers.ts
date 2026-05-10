import * as THREE from "three";
import type { ComponentRegistry } from "@fnayr/ecs";
import type { AssetTypeHandler } from "@fnayr/assets";
import type { MeshRendererData, ModelRendererData } from "./components";
import type { RenderRuntime } from "./runtime";
import {
  applyStandardMaterial,
  clearStandardMaterialTexture,
  defaultStandardMaterial,
  getStandardMaterialTextureSlot,
  isMaterialAsset,
  isStandardMaterialData,
  type MaterialResolver,
  standardMaterialTextureSlots,
} from "./materials";
import {
  applyGltfShadowSettings,
  applyGltfMaterialOverrides,
  applyGltfMaterialOverrideTexture,
  clearGltfMaterialOverrideTexture,
  cloneGltfMeshGeometry,
  createPrimitiveGeometry,
  instantiateGltfModel,
  isMeshAssetGeometry,
  type GltfAsset,
  type TextureResolver,
} from "./systems";
import type { TextureAsset } from "./loaders/texture-loader";

function getStandardMaterial<R extends ComponentRegistry>(
  entity: number,
  runtime: RenderRuntime<R>
): THREE.MeshStandardMaterial | undefined {
  const obj = runtime.get(entity);
  if (!(obj instanceof THREE.Mesh)) {
    return undefined;
  }
  return obj.material instanceof THREE.MeshStandardMaterial
    ? obj.material
    : undefined;
}

function getMesh<R extends ComponentRegistry>(
  entity: number,
  runtime: RenderRuntime<R>
): THREE.Mesh | undefined {
  const obj = runtime.get(entity);
  return obj instanceof THREE.Mesh ? obj : undefined;
}

function getMeshRenderer<R extends ComponentRegistry>(
  entity: number,
  world: Parameters<AssetTypeHandler<R, RenderRuntime<R>>["onReady"]>[3]
): MeshRendererData | undefined {
  return world.getComponent(entity, "MeshRenderer" as any) as
    | MeshRendererData
    | undefined;
}

function clearMeshAssetGeometry<R extends ComponentRegistry>(
  entity: number,
  world: Parameters<AssetTypeHandler<R, RenderRuntime<R>>["onReady"]>[3],
  runtime: RenderRuntime<R>
): void {
  const data = getMeshRenderer(entity, world);
  if (!isMeshAssetGeometry(data?.geometry)) {
    return;
  }

  const mesh = getMesh(entity, runtime);
  if (!mesh) {
    return;
  }

  mesh.geometry.dispose();
  mesh.geometry = createPrimitiveGeometry();
}

function syncMaterialFields(
  material: THREE.MeshStandardMaterial,
  data: MeshRendererData
): void {
  const materialData = data.material;
  if (!isStandardMaterialData(materialData)) {
    return;
  }

  const color = materialData.color;
  material.color.setRGB(color[0], color[1], color[2]);
  material.opacity = color[3];
  const transparent = color[3] < 1;
  if (material.transparent !== transparent) {
    material.transparent = transparent;
    material.needsUpdate = true;
  }
  material.roughness = materialData.roughness;
  material.metalness = materialData.metalness;
  for (const { dataKey, materialKey } of Object.values(
    standardMaterialTextureSlots
  )) {
    if (!materialData[dataKey]) {
      clearStandardMaterialTexture(material, materialKey);
    }
  }
}

function clearTextureSlot(
  material: THREE.MeshStandardMaterial,
  pathKey: string | undefined
): void {
  if (!pathKey) {
    for (const { materialKey } of Object.values(standardMaterialTextureSlots)) {
      clearStandardMaterialTexture(material, materialKey);
    }
    return;
  }

  const slot = getStandardMaterialTextureSlot(pathKey);
  if (slot) {
    clearStandardMaterialTexture(material, slot.materialKey);
  }
}

function applyTextureSlot(
  material: THREE.MeshStandardMaterial,
  pathKey: string,
  asset: TextureAsset
): void {
  const slot = getStandardMaterialTextureSlot(pathKey);
  if (!slot) {
    return;
  }

  clearStandardMaterialTexture(material, slot.materialKey);
  material[slot.materialKey] = asset.texture.clone();
  material.needsUpdate = true;
}

function getModelRenderer<R extends ComponentRegistry>(
  entity: number,
  world: Parameters<AssetTypeHandler<R, RenderRuntime<R>>["onReady"]>[3]
): ModelRendererData | undefined {
  return world.getComponent(entity, "ModelRenderer" as any) as
    | ModelRendererData
    | undefined;
}

function applyCurrentModelMaterialOverrides<R extends ComponentRegistry>(
  entity: number,
  world: Parameters<AssetTypeHandler<R, RenderRuntime<R>>["onReady"]>[3],
  runtime: RenderRuntime<R>,
  materialResolver?: MaterialResolver,
  textureResolver?: TextureResolver
): void {
  const obj = runtime.get(entity);
  if (!obj) {
    return;
  }

  const data = getModelRenderer(entity, world);
  applyGltfMaterialOverrides(
    obj,
    data?.asset.options?.materialOverrides,
    materialResolver,
    textureResolver
  );
}

function applyCurrentModelShadowSettings<R extends ComponentRegistry>(
  entity: number,
  world: Parameters<AssetTypeHandler<R, RenderRuntime<R>>["onReady"]>[3],
  runtime: RenderRuntime<R>
): void {
  const obj = runtime.get(entity);
  if (!obj) {
    return;
  }

  const data = getModelRenderer(entity, world);
  applyGltfShadowSettings(obj, {
    castShadow: data?.castShadow,
    receiveShadow: data?.receiveShadow,
  });
}

function applyCurrentModelSettings<R extends ComponentRegistry>(
  entity: number,
  world: Parameters<AssetTypeHandler<R, RenderRuntime<R>>["onReady"]>[3],
  runtime: RenderRuntime<R>,
  materialResolver?: MaterialResolver,
  textureResolver?: TextureResolver
): void {
  applyCurrentModelShadowSettings(entity, world, runtime);
  applyCurrentModelMaterialOverrides(
    entity,
    world,
    runtime,
    materialResolver,
    textureResolver
  );
}

export type ModelHandlerOptions = {
  materialResolver?: MaterialResolver;
  textureResolver?: TextureResolver;
};

export function createModelHandler<
  R extends ComponentRegistry = ComponentRegistry,
>(options: ModelHandlerOptions = {}): AssetTypeHandler<R, RenderRuntime<R>> {
  return {
    componentType: "ModelRenderer",
    slotFilter: (slot) => slot.pathKey === "asset",
    onReady: (entity, asset, slot, world, runtime) => {
      if (slot.type !== "glb") {
        return;
      }
      const data = getModelRenderer(entity, world);
      instantiateGltfModel(asset as GltfAsset, {
        entity,
        world,
        runtime,
        sub: slot.sub,
        castShadow: data?.castShadow,
        receiveShadow: data?.receiveShadow,
        materialOverrides: data?.asset.options?.materialOverrides,
        materialResolver: options.materialResolver,
        textureResolver: options.textureResolver,
      });
    },
    onClear: (entity, _world, runtime) => {
      runtime.delete(entity);
    },
    onUpdated: (entity, world, runtime) => {
      applyCurrentModelSettings(
        entity,
        world,
        runtime,
        options.materialResolver,
        options.textureResolver
      );
    },
  };
}

export function createModelMaterialOverrideHandler<
  R extends ComponentRegistry = ComponentRegistry,
>(options: ModelHandlerOptions = {}): AssetTypeHandler<R, RenderRuntime<R>> {
  return {
    componentType: "ModelRenderer",
    slotFilter: (slot) =>
      slot.type === "material" &&
      slot.path[0] === "asset" &&
      slot.path[1] === "options" &&
      slot.path[2] === "materialOverrides",
    onReady: (entity, _asset, _slot, world, runtime) => {
      applyCurrentModelMaterialOverrides(
        entity,
        world,
        runtime,
        options.materialResolver,
        options.textureResolver
      );
    },
    onClear: (entity, world, runtime) => {
      applyCurrentModelMaterialOverrides(
        entity,
        world,
        runtime,
        options.materialResolver,
        options.textureResolver
      );
    },
  };
}

export function createModelMaterialOverrideTextureHandler<
  R extends ComponentRegistry = ComponentRegistry,
>(): AssetTypeHandler<R, RenderRuntime<R>> {
  return {
    componentType: "ModelRenderer",
    slotFilter: (slot) =>
      slot.type === "texture" &&
      slot.path[0] === "asset" &&
      slot.path[1] === "options" &&
      slot.path[2] === "materialOverrides" &&
      typeof slot.path[3] === "string" &&
      typeof slot.path[4] === "string",
    onReady: (entity, asset, slot, _world, runtime) => {
      const obj = runtime.get(entity);
      if (!obj) {
        return;
      }
      applyGltfMaterialOverrideTexture(
        obj,
        slot.path[3],
        slot.path[4],
        (asset as TextureAsset).texture
      );
    },
    onClear: (entity, _world, runtime, slot) => {
      const obj = runtime.get(entity);
      if (!obj || !slot?.path[3] || !slot.path[4]) {
        return;
      }
      clearGltfMaterialOverrideTexture(obj, slot.path[3], slot.path[4]);
    },
  };
}

export function createMeshAssetHandler<
  R extends ComponentRegistry = ComponentRegistry,
>(): AssetTypeHandler<R, RenderRuntime<R>> {
  return {
    componentType: "MeshRenderer",
    slotFilter: (slot) => slot.type === "mesh" && slot.pathKey === "geometry",
    onReady: (entity, asset, slot, world, runtime) => {
      const data = getMeshRenderer(entity, world);
      if (!isMeshAssetGeometry(data?.geometry)) {
        return;
      }

      const mesh = getMesh(entity, runtime);
      if (!mesh) {
        return;
      }

      const geometry = cloneGltfMeshGeometry(asset as GltfAsset, slot.sub);
      if (!geometry) {
        console.warn(
          slot.sub
            ? `Mesh asset sub-object "${slot.sub}" not found for entity ${entity}.`
            : `Mesh asset "${slot.uri}" has no mesh geometry for entity ${entity}.`
        );
        return;
      }

      mesh.geometry.dispose();
      mesh.geometry = geometry;
    },
    onClear: (entity, world, runtime) => {
      clearMeshAssetGeometry(entity, world, runtime);
    },
  };
}

export function createTextureHandler<
  R extends ComponentRegistry = ComponentRegistry,
>(): AssetTypeHandler<R, RenderRuntime<R>> {
  return {
    componentType: "MeshRenderer",
    slotFilter: (slot) =>
      slot.type === "texture" &&
      getStandardMaterialTextureSlot(slot.pathKey) !== undefined,
    onReady: (entity, asset, slot, _world, runtime) => {
      const material = getStandardMaterial(entity, runtime);
      if (material) {
        applyTextureSlot(material, slot.pathKey, asset as TextureAsset);
      }
    },
    onClear: (entity, _world, runtime, slot) => {
      const material = getStandardMaterial(entity, runtime);
      if (material) {
        clearTextureSlot(material, slot?.pathKey);
      }
    },
    onAdded: (entity, world, runtime) => {
      const material = getStandardMaterial(entity, runtime);
      const data = world.getComponent(entity, "MeshRenderer" as any) as
        | MeshRendererData
        | undefined;
      if (material && data) {
        syncMaterialFields(material, data);
      }
    },
    onUpdated: (entity, world, runtime) => {
      const material = getStandardMaterial(entity, runtime);
      const data = world.getComponent(entity, "MeshRenderer" as any) as
        | MeshRendererData
        | undefined;
      if (material && data) {
        syncMaterialFields(material, data);
      }
    },
    onRemoved: (entity, _world, runtime) => {
      const material = getStandardMaterial(entity, runtime);
      if (material) {
        clearTextureSlot(material, undefined);
      }
    },
  };
}

export function createMaterialHandler<
  R extends ComponentRegistry = ComponentRegistry,
>(): AssetTypeHandler<R, RenderRuntime<R>> {
  return {
    componentType: "MeshRenderer",
    slotFilter: (slot) => slot.type === "material" && slot.pathKey === "material",
    onReady: (entity, asset, _slot, _world, runtime) => {
      const mesh = getMesh(entity, runtime);
      if (!mesh || !isMaterialAsset(asset)) {
        return;
      }
      mesh.material = applyStandardMaterial(mesh.material, asset.material);
    },
    onClear: (entity, world, runtime) => {
      const data = world.getComponent(entity, "MeshRenderer" as any) as
        | MeshRendererData
        | undefined;
      if (data && isStandardMaterialData(data.material)) {
        return;
      }
      const mesh = getMesh(entity, runtime);
      if (mesh) {
        mesh.material = applyStandardMaterial(
          mesh.material,
          defaultStandardMaterial
        );
      }
    },
  };
}
