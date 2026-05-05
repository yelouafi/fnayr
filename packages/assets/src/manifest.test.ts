import { describe, expect, it } from "vitest";
import {
  collectAssetManifestDependencies,
  getAssetManifestEntry,
  parseAssetManifest,
  resolveAssetManifestDependency,
} from "./manifest";

describe("asset manifest", () => {
  it("parses and normalizes manifest entries", () => {
    const result = parseAssetManifest({
      assets: [
        {
          id: "mat-painted-metal",
          type: "material",
          uri: "materials/painted-metal.json",
          tags: ["metal", "painted"],
          dependencies: [
            {
              type: "texture",
              uri: "textures/painted-metal-base.png",
            },
          ],
          meta: { importedBy: "test" },
        },
      ],
    });

    expect(result.issues).toEqual([]);
    expect(result.manifest).toEqual({
      version: 1,
      assets: [
        {
          id: "mat-painted-metal",
          type: "material",
          uri: "materials/painted-metal.json",
          label: "mat-painted-metal",
          tags: ["metal", "painted"],
          dependencies: [
            {
              type: "texture",
              uri: "textures/painted-metal-base.png",
            },
          ],
          meta: { importedBy: "test" },
        },
      ],
    });
  });

  it("reports duplicate ids, malformed dependencies, and unknown dependency ids", () => {
    const result = parseAssetManifest({
      assets: [
        {
          id: "hero",
          type: "glb",
          uri: "models/hero.glb",
          dependencies: [{ id: "missing" }, { sub: "orphan" }],
        },
        {
          id: "hero",
          type: "texture",
          uri: "textures/hero.png",
        },
      ],
    });

    expect(result.issues).toEqual(
      expect.arrayContaining([
        {
          path: "$.assets[1].id",
          message:
            'Duplicate asset id "hero" first used at $.assets[0].id',
        },
        {
          path: "$.assets[0].dependencies[0].id",
          message: 'Unknown asset dependency id "missing"',
        },
        {
          path: "$.assets[0].dependencies[1]",
          message: "Expected dependency to provide either id or type and uri",
        },
      ])
    );
  });

  it("keeps malformed manifests inspectable while reporting validation issues", () => {
    const result = parseAssetManifest({
      assets: [null],
    });

    expect(result.issues).toEqual(
      expect.arrayContaining([
        {
          path: "$.assets[0]",
          message: "Expected object",
        },
      ])
    );
    expect(result.manifest.assets[0]).toMatchObject({
      id: "",
      type: "",
      uri: "",
      label: "",
      dependencies: [],
    });
  });

  it("resolves dependencies by stable id or direct asset ref", () => {
    const { manifest, issues } = parseAssetManifest({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
          dependencies: [
            { id: "base" },
            { type: "texture", uri: "textures/loose.png", sub: "a" },
          ],
        },
        {
          id: "base",
          label: "Base Color",
          type: "texture",
          uri: "textures/base.png",
          options: { colorSpace: "srgb" },
        },
      ],
    });

    expect(issues).toEqual([]);
    const entry = getAssetManifestEntry(manifest, "mat")!;

    expect(resolveAssetManifestDependency(manifest, entry.dependencies[0])).toEqual({
      id: "base",
      label: "Base Color",
      type: "texture",
      uri: "textures/base.png",
      options: { colorSpace: "srgb" },
    });
    expect(resolveAssetManifestDependency(manifest, entry.dependencies[1])).toEqual({
      type: "texture",
      uri: "textures/loose.png",
      sub: "a",
    });
  });

  it("collects direct and recursive dependencies without replacing raw URI refs", () => {
    const { manifest, issues } = parseAssetManifest({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
          dependencies: [
            { id: "base" },
            { id: "normal" },
            { type: "texture", uri: "textures/loose.png" },
          ],
        },
        {
          id: "base",
          type: "texture",
          uri: "textures/base.png",
        },
        {
          id: "normal",
          type: "texture",
          uri: "textures/normal.png",
          dependencies: [{ id: "normalMask" }],
        },
        {
          id: "normalMask",
          type: "texture",
          uri: "textures/normal-mask.png",
        },
      ],
    });

    expect(issues).toEqual([]);

    expect(collectAssetManifestDependencies(manifest, "mat")).toEqual([
      {
        id: "base",
        label: "base",
        type: "texture",
        uri: "textures/base.png",
      },
      {
        id: "normal",
        label: "normal",
        type: "texture",
        uri: "textures/normal.png",
      },
      {
        type: "texture",
        uri: "textures/loose.png",
      },
    ]);

    expect(
      collectAssetManifestDependencies(manifest, "mat", { recursive: true })
    ).toEqual([
      {
        id: "base",
        label: "base",
        type: "texture",
        uri: "textures/base.png",
      },
      {
        id: "normal",
        label: "normal",
        type: "texture",
        uri: "textures/normal.png",
      },
      {
        type: "texture",
        uri: "textures/loose.png",
      },
      {
        id: "normalMask",
        label: "normalMask",
        type: "texture",
        uri: "textures/normal-mask.png",
      },
    ]);
  });
});
