import { describe, expect, it } from "vitest";
import {
  legacyModelVisualToModelRenderer,
  legacyMeshVisualToMeshRenderer,
  migrateLoadedComponents,
} from "./migration";

describe("rendering component migrations", () => {
  it("converts legacy MeshVisual data into canonical MeshRenderer data", () => {
    const migrated = legacyMeshVisualToMeshRenderer({
      geometry: { kind: "plane", width: 2, height: 3 },
      color: [0.2, 0.4, 0.6, 0.8],
      texture: { kind: "asset", type: "texture", uri: "old.png" },
    });

    expect(migrated).toEqual({
      geometry: { kind: "plane", width: 2, height: 3 },
      material: {
        kind: "standard",
        color: [0.2, 0.4, 0.6, 0.8],
        roughness: 0.5,
        metalness: 0,
        baseColorTexture: {
          kind: "asset",
          type: "texture",
          uri: "old.png",
        },
      },
      castShadow: false,
      receiveShadow: false,
    });
  });

  it("loads unknown legacy MeshVisual as MeshRenderer", () => {
    const migrated = migrateLoadedComponents(
      { Meta: { name: "Ground" } },
      {
        MeshVisual: {
          geometry: { kind: "box", width: 1, height: 2, depth: 3 },
          color: [1, 0, 0, 1],
        },
      }
    );

    expect(migrated.MeshVisual).toBeUndefined();
    expect(migrated.MeshRenderer).toMatchObject({
      geometry: { kind: "box", width: 1, height: 2, depth: 3 },
      material: { color: [1, 0, 0, 1] },
    });
  });

  it("converts legacy ModelVisual data into canonical ModelRenderer data", () => {
    const migrated = legacyModelVisualToModelRenderer({
      asset: {
        kind: "asset",
        type: "glb",
        uri: "robot.glb",
        sub: "arm",
        options: { quality: "preview" },
      },
    });

    expect(migrated).toEqual({
      asset: {
        kind: "asset",
        type: "glb",
        uri: "robot.glb",
        sub: "arm",
        options: { quality: "preview" },
      },
    });
  });

  it("loads unknown legacy ModelVisual as ModelRenderer", () => {
    const migrated = migrateLoadedComponents(
      { Meta: { name: "Robot" } },
      {
        ModelVisual: {
          asset: { kind: "asset", type: "glb", uri: "robot.glb" },
        },
      }
    );

    expect(migrated.ModelVisual).toBeUndefined();
    expect(migrated.ModelRenderer).toEqual({
      asset: { kind: "asset", type: "glb", uri: "robot.glb" },
    });
  });

  it("keeps existing MeshRenderer data when both old and new names are present", () => {
    const meshRenderer = {
      geometry: { kind: "sphere", radius: 1, widthSegments: 8, heightSegments: 4 },
      material: {
        kind: "standard",
        color: [0, 1, 0, 1],
        roughness: 0.25,
        metalness: 0.5,
      },
      castShadow: true,
      receiveShadow: true,
    };

    const migrated = migrateLoadedComponents(
      { MeshRenderer: meshRenderer },
      { MeshVisual: { color: [1, 0, 0, 1] } }
    );

    expect(migrated.MeshRenderer).toBe(meshRenderer);
  });

  it("keeps existing ModelRenderer data when both old and new names are present", () => {
    const modelRenderer = {
      asset: { kind: "asset", type: "glb", uri: "new.glb" },
    };

    const migrated = migrateLoadedComponents(
      { ModelRenderer: modelRenderer },
      {
        ModelVisual: {
          asset: { kind: "asset", type: "glb", uri: "old.glb" },
        },
      }
    );

    expect(migrated.ModelRenderer).toBe(modelRenderer);
  });

  it("keeps existing ModelRenderer asset options during migration", () => {
    const modelRenderer = {
      asset: {
        kind: "asset",
        type: "glb",
        uri: "new.glb",
        options: {
          quality: "preview",
          materialOverrides: {
            "mesh/RobotMesh": {
              kind: "standard",
              color: [0.2, 0.4, 0.8, 1],
              roughness: 0.35,
              metalness: 0.1,
            },
          },
        },
      },
    };

    const migrated = migrateLoadedComponents({ ModelRenderer: modelRenderer });

    expect(migrated.ModelRenderer).toBe(modelRenderer);
  });
});
