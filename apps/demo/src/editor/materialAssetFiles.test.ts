import { describe, expect, it } from "vitest";
import {
  createMaterialAssetFile,
  materialAssetFromStandardMaterial,
  slugifyMaterialName,
  uniqueMaterialPath,
} from "./materialAssetFiles";
import { AssetManager } from "../engine/assets";
import { AssetManifestStore } from "./AssetManifestStore";
import { AssetUriResolver } from "./AssetUriResolver";
import type { ProjectFolder } from "./ProjectFolder";
import type { TreeNode } from "./ProjectFolder";

function makeProjectFolder(tree: TreeNode[]): ProjectFolder {
  return {
    isOpen: true,
    listTree: async () => tree,
    writeTextFile: async () => {},
    createObjectURL: (path: string) => `/api/assets/file/${path}`,
    subscribe: () => () => {},
    getSnapshot: () => 0,
  } as unknown as ProjectFolder;
}

describe("materialAssetFiles", () => {
  it("slugifies material names", () => {
    expect(slugifyMaterialName("Box Material")).toBe("box-material");
    expect(slugifyMaterialName("  Painted Metal! ")).toBe("painted-metal");
    expect(slugifyMaterialName("")).toBe("material");
  });

  it("creates unique material asset paths", () => {
    const tree: TreeNode[] = [
      {
        kind: "directory",
        name: "materials",
        path: "materials",
        children: [
          {
            kind: "file",
            name: "box-material.material.json",
            path: "materials/box-material.material.json",
          },
          {
            kind: "file",
            name: "box-material-2.material.json",
            path: "materials/box-material-2.material.json",
          },
        ],
      },
    ];

    expect(uniqueMaterialPath("Box Material", tree)).toBe(
      "materials/box-material-3.material.json"
    );
  });

  it("creates a cloned material asset from embedded material data", () => {
    const material = {
      kind: "standard" as const,
      color: [0.1, 0.2, 0.3, 1] as [number, number, number, number],
      roughness: 0.2,
      metalness: 0.8,
      baseColorTexture: {
        kind: "asset" as const,
        type: "texture" as const,
        uri: "textures/base.png",
      },
    };

    const asset = materialAssetFromStandardMaterial(material);
    material.color[0] = 0.9;
    material.baseColorTexture.uri = "textures/changed.png";

    expect(asset).toEqual({
      material: {
        kind: "standard",
        color: [0.1, 0.2, 0.3, 1],
        roughness: 0.2,
        metalness: 0.8,
        baseColorTexture: {
          kind: "asset",
          type: "texture",
          uri: "textures/base.png",
        },
      },
    });
  });

  it("writes standard materials as unique material assets and registers them", async () => {
    const tree: TreeNode[] = [
      {
        kind: "directory",
        name: "materials",
        path: "materials",
        children: [
          {
            kind: "file",
            name: "material.material.json",
            path: "materials/material.material.json",
          },
        ],
      },
    ];
    const writes: { path: string; text: string; mime: string }[] = [];
    const folder = {
      ...makeProjectFolder(tree),
      writeTextFile: async (path: string, text: string, mime: string) => {
        writes.push({ path, text, mime });
      },
    } as unknown as ProjectFolder;
    const store = new AssetManifestStore(
      folder,
      new AssetManager(),
      new AssetUriResolver(folder)
    );

    const result = await createMaterialAssetFile(folder, store, {
      name: "Material",
      material: {
        kind: "standard",
        color: [0.3, 0.4, 0.5, 1],
        roughness: 0.6,
        metalness: 0.1,
      },
      meta: {
        editorGenerated: true,
        owner: "texture-drop",
        cleanupOnUnused: true,
      },
    });

    expect(result).toMatchObject({
      path: "materials/material-2.material.json",
      stableUri: "asset:materials-material-2-material",
    });
    expect(result.text).toContain('"kind": "standard"');
    expect(writes).toHaveLength(2);
    expect(writes[0]).toMatchObject({
      path: "materials/material-2.material.json",
      mime: "application/json",
    });
    expect(JSON.parse(writes[0].text)).toMatchObject({
      material: {
        kind: "standard",
        color: [0.3, 0.4, 0.5, 1],
      },
    });
    expect(writes[1].path).toBe("assets/asset-manifest.json");
    expect(store.getEntryByUri("materials/material-2.material.json")).toMatchObject({
      label: "Material",
      type: "material",
      meta: {
        editorGenerated: true,
        owner: "texture-drop",
        cleanupOnUnused: true,
      },
    });
  });
});
