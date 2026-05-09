import { describe, expect, it, vi } from "vitest";
import { s } from "@fnayr/ecs";
import { MeshRenderer } from "@fnayr/three-engine";
import type { MeshRendererData } from "@fnayr/three-engine";
import type { AssetManifestStore } from "@fnayr/editor-assets";
import {
  getComponentDefaultValue,
  getInitialCollapsedComponents,
} from "./EntityInspector";

function makeAssetManifestStore(): AssetManifestStore {
  return {
    manifest: { version: 1, assets: [] },
    getStableUriForPath: vi.fn((path: string) =>
      path === "materials/default.material.json"
        ? "asset:materials-default"
        : undefined
    ),
  } as unknown as AssetManifestStore;
}

describe("EntityInspector helpers", () => {
  it("keeps Transform3D expanded and other components collapsed initially", () => {
    expect(
      getInitialCollapsedComponents({
        Meta: {},
        Transform3D: {},
        MeshRenderer: {},
      })
    ).toEqual({
      Meta: true,
      MeshRenderer: true,
    });
  });

  it("adds the editor default material when creating a MeshRenderer component", () => {
    const value = getComponentDefaultValue({
      type: "MeshRenderer",
      schema: MeshRenderer,
      assetManifestStore: makeAssetManifestStore(),
      projectFolderOpen: true,
    }) as MeshRendererData;

    expect(value).toMatchObject({
      geometry: { kind: "box", width: 1, height: 1, depth: 1 },
      material: {
        kind: "material",
        type: "material",
        uri: "asset:materials-default",
      },
      castShadow: false,
      receiveShadow: false,
    });
  });

  it("creates the selected tagged-union variant default", () => {
    const schema = s.tagged("kind", {
      ambient: s.object({
        kind: s.literal("ambient"),
        intensity: s.number({ default: 1 }),
      }),
      directional: s.object({
        kind: s.literal("directional"),
        intensity: s.number({ default: 2 }),
      }),
    });

    expect(
      getComponentDefaultValue({
        type: "Light",
        schema,
        variant: "directional",
        assetManifestStore: makeAssetManifestStore(),
        projectFolderOpen: true,
      })
    ).toEqual({
      kind: "directional",
      intensity: 2,
    });
  });
});
