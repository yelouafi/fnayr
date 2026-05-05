import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { GltfAssetLoader, TextureAssetLoader } from "./loaders";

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
