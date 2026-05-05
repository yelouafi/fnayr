import * as THREE from "three";
import type { ComponentRegistry } from "../ecs/types";
import type { ThreeBinding } from "./binding";
import type { renderingRegistry } from "./components";
import type { AssetTypeHandler } from "@fnayr/assets";
import type { TextureAsset } from "./loaders/texture-loader";
import {
  instantiateGltfModel,
  type GltfAsset,
  type MeshRendererData,
} from "@fnayr/three-engine";

type RenderRegistry = typeof renderingRegistry & ComponentRegistry;

/* ------------------------------------------------------------------ */
/*  Default asset type handlers                                        */
/* ------------------------------------------------------------------ */

export function createModelHandler(): AssetTypeHandler<RenderRegistry, ThreeBinding<RenderRegistry>> {
  return {
    componentType: "ModelRenderer",
    onReady: (entity, asset, slot, world, binding) => {
      instantiateGltfModel(asset as GltfAsset, {
        entity,
        world,
        runtime: binding,
        sub: slot.sub,
      });
    },
    onClear: (entity, _world, binding) => {
      binding.delete(entity);
    },
  };
}

function getStandardMaterial(
  entity: number,
  binding: ThreeBinding<RenderRegistry>
): THREE.MeshStandardMaterial | undefined {
  const obj = binding.get(entity);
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
  const color = data.material.color;
  material.color.setRGB(color[0], color[1], color[2]);
  material.opacity = color[3];
  const transparent = color[3] < 1;
  if (material.transparent !== transparent) {
    material.transparent = transparent;
    material.needsUpdate = true;
  }
  material.roughness = data.material.roughness;
  material.metalness = data.material.metalness;
}

function clearBaseColorTexture(material: THREE.MeshStandardMaterial): void {
  if (!material.map) {
    return;
  }
  material.map.dispose();
  material.map = null;
  material.needsUpdate = true;
}

export function createTextureHandler(): AssetTypeHandler<RenderRegistry, ThreeBinding<RenderRegistry>> {
  return {
    componentType: "MeshRenderer",
    onReady: (entity, asset, _slot, _world, binding) => {
      const material = getStandardMaterial(entity, binding);
      if (material) {
        clearBaseColorTexture(material);
        material.map = (asset as TextureAsset).texture.clone();
        material.needsUpdate = true;
      }
    },
    onClear: (entity, _world, binding) => {
      const material = getStandardMaterial(entity, binding);
      if (material) {
        clearBaseColorTexture(material);
      }
    },
    onAdded: (entity, world, binding) => {
      const material = getStandardMaterial(entity, binding);
      const data = world.getComponent(entity, "MeshRenderer" as any) as
        | MeshRendererData
        | undefined;
      if (material && data) {
        syncMaterialFields(material, data);
      }
    },
    onUpdated: (entity, world, binding) => {
      const material = getStandardMaterial(entity, binding);
      const data = world.getComponent(entity, "MeshRenderer" as any) as
        | MeshRendererData
        | undefined;
      if (material && data) {
        syncMaterialFields(material, data);
      }
    },
    onRemoved: (entity, _world, binding) => {
      const material = getStandardMaterial(entity, binding);
      if (material) {
        clearBaseColorTexture(material);
      }
    },
  };
}
