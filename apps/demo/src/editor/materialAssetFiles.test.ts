import { describe, expect, it } from "vitest";
import {
  materialAssetFromStandardMaterial,
  slugifyMaterialName,
  uniqueMaterialPath,
} from "./materialAssetFiles";
import type { TreeNode } from "./ProjectFolder";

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
});
