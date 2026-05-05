import * as THREE from "three";
import type { ComponentRegistry } from "@fnayr/ecs";
import type { AssetTypeHandler } from "@fnayr/assets";
import type { MeshRendererData } from "./components";
import type { RenderRuntime } from "./runtime";
import { isStandardMaterialData } from "./materials";
import {
  instantiateGltfModel,
  type GltfAsset,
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
  if (!materialData.baseColorTexture) {
    clearBaseColorTexture(material);
  }
}

function clearBaseColorTexture(material: THREE.MeshStandardMaterial): void {
  if (!material.map) {
    return;
  }
  material.map.dispose();
  material.map = null;
  material.needsUpdate = true;
}

export function createModelHandler<
  R extends ComponentRegistry = ComponentRegistry,
>(): AssetTypeHandler<R, RenderRuntime<R>> {
  return {
    componentType: "ModelRenderer",
    onReady: (entity, asset, slot, world, runtime) => {
      instantiateGltfModel(asset as GltfAsset, {
        entity,
        world,
        runtime,
        sub: slot.sub,
      });
    },
    onClear: (entity, _world, runtime) => {
      runtime.delete(entity);
    },
  };
}

export function createTextureHandler<
  R extends ComponentRegistry = ComponentRegistry,
>(): AssetTypeHandler<R, RenderRuntime<R>> {
  return {
    componentType: "MeshRenderer",
    onReady: (entity, asset, _slot, _world, runtime) => {
      const material = getStandardMaterial(entity, runtime);
      if (material) {
        clearBaseColorTexture(material);
        material.map = (asset as TextureAsset).texture.clone();
        material.needsUpdate = true;
      }
    },
    onClear: (entity, _world, runtime) => {
      const material = getStandardMaterial(entity, runtime);
      if (material) {
        clearBaseColorTexture(material);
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
        clearBaseColorTexture(material);
      }
    },
  };
}
