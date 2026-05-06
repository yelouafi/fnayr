import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import {
  applyMaterial,
  applyStandardMaterial,
  cloneStandardMaterialData,
  createDefaultMaterialAsset,
  createMaterial,
  defaultStandardMaterial,
  isMaterialAssetRefData,
  isStandardMaterialData,
  materializeMaterialAsset,
  resolveMaterialGraph,
  stringifyMaterialAsset,
} from "./materials";

describe("three-engine material helpers", () => {
  it("identifies inline standard materials and material refs", () => {
    expect(
      isStandardMaterialData({
        kind: "standard",
        color: [1, 1, 1, 1],
        roughness: 0.5,
        metalness: 0,
      })
    ).toBe(true);
    expect(isStandardMaterialData({ kind: "material", uri: "x" })).toBe(false);
    expect(
      isMaterialAssetRefData({
        kind: "material",
        type: "material",
        uri: "x",
      })
    ).toBe(true);
    expect(isMaterialAssetRefData({ kind: "material" })).toBe(false);
  });

  it("resolves material refs through object resolvers and falls back safely", () => {
    const resolver = {
      get(uri: string, sub?: string) {
        if (uri !== "materials/paint" || sub !== "blue") {
          return undefined;
        }
        return {
          kind: "standard" as const,
          color: [0, 0, 1, 1] as [number, number, number, number],
          roughness: 0.2,
          metalness: 0.6,
        };
      },
    };

    expect(
      resolveMaterialGraph(
        {
          kind: "material",
          type: "material",
          uri: "materials/paint",
          sub: "blue",
        },
        resolver
      )
    ).toMatchObject({
      kind: "standard",
      color: [0, 0, 1, 1],
      roughness: 0.2,
      metalness: 0.6,
    });

    expect(
      resolveMaterialGraph({
        kind: "material",
        type: "material",
        uri: "missing",
      })
    ).toEqual(defaultStandardMaterial);
  });

  it("clones default material data before exposing mutable fallback values", () => {
    const source = {
      ...defaultStandardMaterial,
      normalTexture: {
        kind: "asset" as const,
        type: "texture" as const,
        uri: "normal.png",
      },
    };
    const cloned = cloneStandardMaterialData(source);

    const mutableColor = cloned.color as unknown as number[];
    mutableColor[0] = 0;
    cloned.normalTexture!.uri = "changed.png";

    expect(defaultStandardMaterial.color[0]).toBe(0.8);
    expect(source.normalTexture.uri).toBe("normal.png");
  });

  it("creates, materializes, and stringifies serializable material assets", () => {
    const asset = createDefaultMaterialAsset();

    expect(asset).toEqual({
      material: defaultStandardMaterial,
    });
    expect(asset.material).not.toBe(defaultStandardMaterial);
    expect(asset.material.color).not.toBe(defaultStandardMaterial.color);

    const result = materializeMaterialAsset({
      material: {
        kind: "standard",
        color: [0.1, 0.2, 0.3, 1],
      },
    });
    expect(result.issues).toEqual([]);
    expect(result.value.material).toMatchObject({
      roughness: 0.5,
      metalness: 0,
    });
    expect(JSON.parse(stringifyMaterialAsset(result.value))).toEqual(
      result.value
    );
  });

  it("creates and applies resolved material refs as MeshStandardMaterial", () => {
    const resolver = vi.fn(() => ({
      kind: "standard" as const,
      color: [0.2, 0.3, 0.4, 0.5] as [number, number, number, number],
      roughness: 0.7,
      metalness: 0.1,
    }));

    const material = createMaterial(
      { kind: "material", type: "material", uri: "materials/smoke" },
      resolver
    );

    expect(material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(material.color.r).toBe(0.2);
    expect(material.opacity).toBe(0.5);
    expect(material.transparent).toBe(true);

    applyMaterial(
      material,
      { kind: "material", type: "material", uri: "materials/smoke" },
      () => ({
        kind: "standard",
        color: [0.9, 0.8, 0.7, 1] as [number, number, number, number],
        roughness: 0.1,
        metalness: 0.9,
      })
    );

    expect(material.color.r).toBe(0.9);
    expect(material.roughness).toBe(0.1);
    expect(material.metalness).toBe(0.9);
  });

  it("clears stale texture maps when inline data no longer references them", () => {
    const material = new THREE.MeshStandardMaterial();
    material.map = new THREE.Texture();
    material.normalMap = new THREE.Texture();
    const baseDispose = vi.spyOn(material.map, "dispose");
    const normalDispose = vi.spyOn(material.normalMap, "dispose");

    applyStandardMaterial(material, {
      kind: "standard",
      color: [1, 1, 1, 1],
      roughness: 0.5,
      metalness: 0,
    });

    expect(baseDispose).toHaveBeenCalledTimes(1);
    expect(normalDispose).toHaveBeenCalledTimes(1);
    expect(material.map).toBeNull();
    expect(material.normalMap).toBeNull();
  });
});
