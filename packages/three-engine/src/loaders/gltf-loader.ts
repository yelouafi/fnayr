import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import type { AssetLoader } from "@fnayr/assets";
import type { GltfAsset } from "../systems";

export type { GltfAsset };
export type MeshAsset = GltfAsset;

export class GltfAssetLoader implements AssetLoader<GltfAsset> {
  private readonly loader: GLTFLoader;
  private readonly dracoLoader: DRACOLoader;

  constructor(loader?: GLTFLoader) {
    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath(
      "https://www.gstatic.com/draco/versioned/decoders/1.5.7/",
    );
    this.loader = loader ?? new GLTFLoader();
    this.loader.setDRACOLoader(this.dracoLoader);
  }

  load(uri: string): Promise<GltfAsset> {
    return new Promise((resolve, reject) => {
      this.loader.load(
        uri,
        (gltf: GLTF) => resolve({ gltf }),
        undefined,
        (error) =>
          reject(error instanceof Error ? error : new Error(String(error))),
      );
    });
  }

  dispose(asset: GltfAsset): void {
    asset.gltf.scene.traverse((node) => {
      const maybeMesh = node as THREE.Mesh;
      if (maybeMesh.geometry) {
        maybeMesh.geometry.dispose();
      }
      if (maybeMesh.material) {
        const materials = Array.isArray(maybeMesh.material)
          ? maybeMesh.material
          : [maybeMesh.material];
        for (const material of materials) {
          disposeMaterialMaps(material);
          material.dispose();
        }
      }
    });
  }
}

export class MeshAssetLoader extends GltfAssetLoader {}

function disposeMaterialMaps(material: THREE.Material): void {
  const maybeTextured = material as THREE.Material & {
    map?: THREE.Texture | null;
    normalMap?: THREE.Texture | null;
    roughnessMap?: THREE.Texture | null;
    metalnessMap?: THREE.Texture | null;
    emissiveMap?: THREE.Texture | null;
    aoMap?: THREE.Texture | null;
  };
  maybeTextured.map?.dispose();
  maybeTextured.normalMap?.dispose();
  maybeTextured.roughnessMap?.dispose();
  maybeTextured.metalnessMap?.dispose();
  maybeTextured.emissiveMap?.dispose();
  maybeTextured.aoMap?.dispose();
}
