import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  GltfAssetLoader,
  MaterialAssetLoader,
  TextureAssetLoader,
} from "./loaders";

describe("three-engine asset loaders", () => {
  it("loads and disposes texture assets", async () => {
    const texture = new THREE.Texture();
    const rawLoader = {
      load: vi.fn((uri, onLoad) => {
        onLoad(texture);
        return texture;
      }),
    } as unknown as THREE.TextureLoader;
    const assetLoader = new TextureAssetLoader(rawLoader);

    const asset = await assetLoader.load("textures/checker.png");

    expect(rawLoader.load).toHaveBeenCalledWith(
      "textures/checker.png",
      expect.any(Function),
      undefined,
      expect.any(Function),
    );
    expect(asset.texture).toBe(texture);

    const dispose = vi.spyOn(texture, "dispose");
    assetLoader.dispose(asset);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("loads glTF assets through GLTFLoader", async () => {
    const gltf = { scene: new THREE.Group() };
    const rawLoader = {
      setDRACOLoader: vi.fn(),
      load: vi.fn((uri, onLoad) => {
        onLoad(gltf);
      }),
    } as unknown as GLTFLoader;
    const assetLoader = new GltfAssetLoader(rawLoader);

    const asset = await assetLoader.load("models/robot.glb");

    expect(rawLoader.setDRACOLoader).toHaveBeenCalledTimes(1);
    expect(rawLoader.load).toHaveBeenCalledWith(
      "models/robot.glb",
      expect.any(Function),
      undefined,
      expect.any(Function),
    );
    expect(asset.gltf).toBe(gltf);
  });

  it("loads material assets from JSON and applies schema defaults", async () => {
    const fetchAsset = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({
        material: {
          kind: "standard",
          color: [1, 0.25, 0.1, 1],
        },
      }),
    }));
    const assetLoader = new MaterialAssetLoader(fetchAsset);

    const asset = await assetLoader.load("materials/red.json");

    expect(fetchAsset).toHaveBeenCalledWith("materials/red.json", undefined);
    expect(asset).toEqual({
      material: {
        kind: "standard",
        color: [1, 0.25, 0.1, 1],
        roughness: 0.5,
        metalness: 0,
      },
    });
  });

  it("rejects invalid material asset JSON", async () => {
    const assetLoader = new MaterialAssetLoader(async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({
        material: {
          kind: "standard",
          color: [2, 0, 0, 1],
        },
      }),
    }));

    await expect(assetLoader.load("materials/bad.json")).rejects.toThrow(
      'Invalid material asset "materials/bad.json"'
    );
  });

  it("disposes glTF geometries, materials, and material textures", () => {
    const map = new THREE.Texture();
    const normalMap = new THREE.Texture();
    const material = new THREE.MeshStandardMaterial({ map, normalMap });
    const geometry = new THREE.BoxGeometry();
    const mesh = new THREE.Mesh(geometry, material);
    const scene = new THREE.Group();
    scene.add(mesh);

    const geometryDispose = vi.spyOn(geometry, "dispose");
    const materialDispose = vi.spyOn(material, "dispose");
    const mapDispose = vi.spyOn(map, "dispose");
    const normalMapDispose = vi.spyOn(normalMap, "dispose");

    const rawLoader = {
      setDRACOLoader: vi.fn(),
      load: vi.fn(),
    } as unknown as GLTFLoader;
    const assetLoader = new GltfAssetLoader(rawLoader);

    assetLoader.dispose({ gltf: { scene } });

    expect(geometryDispose).toHaveBeenCalledTimes(1);
    expect(materialDispose).toHaveBeenCalledTimes(1);
    expect(mapDispose).toHaveBeenCalledTimes(1);
    expect(normalMapDispose).toHaveBeenCalledTimes(1);
  });
});
