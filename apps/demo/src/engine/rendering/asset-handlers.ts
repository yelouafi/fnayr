import * as THREE from "three";
import { clone as skeletonClone } from "three/addons/utils/SkeletonUtils.js";
import type { ComponentRegistry, World } from "../ecs/types";
import type { ThreeBinding } from "./binding";
import type { renderingRegistry } from "./components";
import type { AssetTypeHandler, SlotEntry } from "../assets/systems";
import { applyTransform } from "./systems";
import type { TextureAsset } from "./loaders/texture-loader";
import type { MeshRendererData } from "@fnayr/three-engine";

type RenderRegistry = typeof renderingRegistry & ComponentRegistry;

// Concrete data shapes for typed assertions (mirrors schema-derived values)
type Transform3DData = {
  position: [number, number, number];
  rotation: [number, number, number, number];
  scale: [number, number, number];
};

type GltfAsset = { gltf: { scene: THREE.Object3D } };

/* ------------------------------------------------------------------ */
/*  instantiateGltf                                                   */
/* ------------------------------------------------------------------ */

function instantiateGltf(
  gltfAsset: GltfAsset,
  sub: string | undefined,
  entity: number,
  world: World<RenderRegistry>,
  binding: ThreeBinding<RenderRegistry>,
): void {
  const clone = skeletonClone(gltfAsset.gltf.scene);

  if (sub) {
    const subNode = clone.getObjectByName(sub);
    if (subNode) {
      // Hide everything
      clone.traverse((n) => {
        n.visible = false;
      });
      // Show the sub-node and its descendants
      subNode.traverse((n) => {
        n.visible = true;
      });
      // Walk up from subNode.parent to root setting visible
      let parent = subNode.parent;
      while (parent) {
        parent.visible = true;
        parent = parent.parent;
      }
    } else {
      console.warn(
        `Sub-object "${sub}" not found in glTF scene for entity ${entity}; showing full clone.`,
      );
    }
  }

  // Apply Transform3D if present
  const transform = world.getComponent(entity, "Transform3D") as Transform3DData | undefined;
  if (transform) {
    applyTransform(clone, transform);
  }

  clone.userData.entityId = entity;
  binding.set(entity, clone);
  binding.scene.add(clone);
}

/* ------------------------------------------------------------------ */
/*  Default asset type handlers                                        */
/* ------------------------------------------------------------------ */

export function createModelHandler(): AssetTypeHandler<RenderRegistry, ThreeBinding<RenderRegistry>> {
  return {
    componentType: "ModelVisual",
    onReady: (entity, asset, slot, world, binding) => {
      instantiateGltf(asset as GltfAsset, slot.sub, entity, world, binding);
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
