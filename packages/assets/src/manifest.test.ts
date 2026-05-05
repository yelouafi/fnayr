import { describe, expect, it, vi } from "vitest";
import { AssetManager } from "./manager";
import {
  collectAssetManifestDependencies,
  createManifestUriResolver,
  getAssetManifestEntry,
  parseAssetManifest,
  preloadAssetGraph,
  resolveAssetManifestDependency,
} from "./manifest";
import type { AssetLoader } from "./types";

function deferredLoader() {
  const pending = new Map<string, { resolve: (asset: unknown) => void }>();
  const disposed: unknown[] = [];
  const loader: AssetLoader<unknown> = {
    load: vi.fn(
      (uri: string) =>
        new Promise((resolve) => {
          pending.set(uri, { resolve });
        })
    ),
    dispose: vi.fn((asset: unknown) => {
      disposed.push(asset);
    }),
  };

  return {
    loader,
    pending,
    disposed,
    resolve(uri: string, asset: unknown) {
      pending.get(uri)?.resolve(asset);
      pending.delete(uri);
    },
  };
}

function immediateLoader() {
  const disposed: unknown[] = [];
  const loader: AssetLoader<unknown> = {
    load: vi.fn((uri: string) => Promise.resolve(`asset:${uri}`)),
    dispose: vi.fn((asset: unknown) => {
      disposed.push(asset);
    }),
  };
  return { loader, disposed };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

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

  it("preloads an asset graph through the AssetManager", () => {
    const { manifest, issues } = parseAssetManifest({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
          dependencies: [
            { id: "base" },
            { id: "normal" },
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
        },
      ],
    });
    expect(issues).toEqual([]);

    const assetManager = new AssetManager();
    const materialLoader = deferredLoader();
    const textureLoader = deferredLoader();
    assetManager.registerLoader("material", materialLoader.loader);
    assetManager.registerLoader("texture", textureLoader.loader);

    const preload = preloadAssetGraph(assetManager, manifest, "mat");

    expect(preload.missing).toEqual([]);
    expect(preload.requested.map((request) => request.key)).toEqual([
      "material::materials/mat.json",
      "texture::textures/base.png",
      "texture::textures/normal.png",
    ]);
    expect(materialLoader.loader.load).toHaveBeenCalledWith(
      "materials/mat.json",
      undefined
    );
    expect(textureLoader.loader.load).toHaveBeenCalledWith(
      "textures/base.png",
      undefined
    );
    expect(textureLoader.loader.load).toHaveBeenCalledWith(
      "textures/normal.png",
      undefined
    );
    expect(assetManager.getStats()).toEqual({
      total: 3,
      loading: 3,
      ready: 0,
      error: 0,
    });
  });

  it("releases graph preload refs idempotently", async () => {
    const { manifest } = parseAssetManifest({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
          dependencies: [{ type: "texture", uri: "textures/base.png" }],
        },
      ],
    });
    const assetManager = new AssetManager();
    const materialLoader = immediateLoader();
    const textureLoader = immediateLoader();
    assetManager.registerLoader("material", materialLoader.loader);
    assetManager.registerLoader("texture", textureLoader.loader);

    const preload = preloadAssetGraph(assetManager, manifest, "mat");
    await flush();

    expect(assetManager.getStats()).toEqual({
      total: 2,
      loading: 0,
      ready: 2,
      error: 0,
    });

    preload.release();
    preload.release();

    expect(assetManager.getStats()).toEqual({
      total: 0,
      loading: 0,
      ready: 0,
      error: 0,
    });
    expect(materialLoader.disposed).toEqual(["asset:materials/mat.json"]);
    expect(textureLoader.disposed).toEqual(["asset:textures/base.png"]);
  });

  it("dedupes graph preload through normal cache ref-counting", () => {
    const { manifest } = parseAssetManifest({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
          dependencies: [{ type: "texture", uri: "textures/shared.png" }],
        },
      ],
    });
    const assetManager = new AssetManager();
    const materialLoader = deferredLoader();
    const textureLoader = deferredLoader();
    assetManager.registerLoader("material", materialLoader.loader);
    assetManager.registerLoader("texture", textureLoader.loader);

    const first = preloadAssetGraph(assetManager, manifest, "mat");
    const second = preloadAssetGraph(assetManager, manifest, "mat");

    expect(materialLoader.loader.load).toHaveBeenCalledTimes(1);
    expect(textureLoader.loader.load).toHaveBeenCalledTimes(1);
    expect(
      assetManager.peek(AssetManager.cacheKey("material", "materials/mat.json"))
        ?.refCount
    ).toBe(2);
    expect(
      assetManager.peek(AssetManager.cacheKey("texture", "textures/shared.png"))
        ?.refCount
    ).toBe(2);

    first.release();
    expect(
      assetManager.peek(AssetManager.cacheKey("texture", "textures/shared.png"))
        ?.refCount
    ).toBe(1);
    second.release();
    expect(
      assetManager.peek(AssetManager.cacheKey("texture", "textures/shared.png"))
    ).toBeUndefined();
  });

  it("reports missing loaders by default and can throw with cleanup", () => {
    const { manifest } = parseAssetManifest({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
          dependencies: [{ type: "texture", uri: "textures/missing.png" }],
        },
      ],
    });

    const assetManager = new AssetManager();
    const materialLoader = deferredLoader();
    assetManager.registerLoader("material", materialLoader.loader);

    const preload = preloadAssetGraph(assetManager, manifest, "mat");

    expect(preload.requested.map((request) => request.key)).toEqual([
      "material::materials/mat.json",
    ]);
    expect(preload.missing).toEqual([
      {
        type: "texture",
        uri: "textures/missing.png",
        key: "texture::textures/missing.png",
        requestUri: "textures/missing.png",
        reason: "missingLoader",
      },
    ]);
    preload.release();

    expect(() =>
      preloadAssetGraph(assetManager, manifest, "mat", {
        onMissingLoader: "throw",
      })
    ).toThrow(
      'No loader registered for asset type "texture" while preloading asset graph'
    );
    expect(
      assetManager.peek(AssetManager.cacheKey("material", "materials/mat.json"))
    ).toBeUndefined();
  });

  it("resolves stable manifest asset URIs and passes raw URIs through", async () => {
    const { manifest } = parseAssetManifest({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
        },
      ],
    });
    const resolve = createManifestUriResolver(manifest);

    await expect(resolve("asset:mat", { type: "material" })).resolves.toBe(
      "materials/mat.json"
    );
    await expect(resolve("materials/raw.json", { type: "material" })).resolves.toBe(
      "materials/raw.json"
    );
  });

  it("reports unknown stable ids and type mismatches", async () => {
    const { manifest } = parseAssetManifest({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
        },
      ],
    });
    const resolve = createManifestUriResolver(manifest);

    await expect(resolve("asset:missing", { type: "material" })).rejects.toThrow(
      'Unknown asset manifest id "missing"'
    );
    await expect(resolve("asset:mat", { type: "texture" })).rejects.toThrow(
      'Asset manifest id "mat" is type "material", not "texture"'
    );
    await expect(
      createManifestUriResolver(manifest, {
        onUnknownId: "passthrough",
      })("asset:missing", { type: "material" })
    ).resolves.toBe("asset:missing");
    await expect(
      createManifestUriResolver(manifest, {
        validateType: false,
      })("asset:mat", { type: "texture" })
    ).resolves.toBe("materials/mat.json");
  });

  it("composes manifest URI resolution with another resolver", async () => {
    const { manifest } = parseAssetManifest({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
        },
      ],
    });
    const next = vi.fn((uri: string) => `/api/assets/file/${uri}`);
    const resolve = createManifestUriResolver(manifest, { next });

    await expect(resolve("asset:mat", { type: "material" })).resolves.toBe(
      "/api/assets/file/materials/mat.json"
    );
    expect(next).toHaveBeenCalledWith("materials/mat.json", {
      type: "material",
    });
  });

  it("lets AssetManager load stable manifest URIs through the resolver", async () => {
    const { manifest } = parseAssetManifest({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
        },
      ],
    });
    const assetManager = new AssetManager();
    const materialLoader = deferredLoader();
    assetManager.registerLoader("material", materialLoader.loader);
    assetManager.uriResolver = createManifestUriResolver(manifest);

    assetManager.request("material", "asset:mat", { quality: "preview" });
    await flush();

    expect(materialLoader.loader.load).toHaveBeenCalledWith(
      "materials/mat.json",
      { quality: "preview" }
    );
    expect(
      assetManager.peek(AssetManager.cacheKey("material", "asset:mat"))
        ?.refCount
    ).toBe(1);
  });

  it("records resolver validation failures as asset load errors", async () => {
    const { manifest } = parseAssetManifest({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
        },
      ],
    });
    const assetManager = new AssetManager();
    const textureLoader = deferredLoader();
    assetManager.registerLoader("texture", textureLoader.loader);
    assetManager.uriResolver = createManifestUriResolver(manifest);

    const entry = assetManager.request("texture", "asset:mat");
    await flush();

    expect(entry.status).toBe("error");
    expect(entry.error?.message).toBe(
      'Asset manifest id "mat" is type "material", not "texture"'
    );
    expect(textureLoader.loader.load).not.toHaveBeenCalled();
  });

  it("can warm stable manifest URIs so runtime stable refs find the same cache", async () => {
    const { manifest } = parseAssetManifest({
      assets: [
        {
          id: "mat",
          type: "material",
          uri: "materials/mat.json",
          dependencies: [{ id: "base" }],
        },
        {
          id: "base",
          type: "texture",
          uri: "textures/base.png",
        },
      ],
    });
    const assetManager = new AssetManager();
    const materialLoader = deferredLoader();
    const textureLoader = deferredLoader();
    assetManager.registerLoader("material", materialLoader.loader);
    assetManager.registerLoader("texture", textureLoader.loader);
    assetManager.uriResolver = createManifestUriResolver(manifest);

    const warmup = preloadAssetGraph(assetManager, manifest, "mat", {
      uriMode: "stable",
    });
    await flush();

    expect(warmup.requested.map((request) => request.key)).toEqual([
      "material::asset:mat",
      "texture::asset:base",
    ]);
    expect(materialLoader.loader.load).toHaveBeenCalledWith(
      "materials/mat.json",
      undefined
    );
    expect(textureLoader.loader.load).toHaveBeenCalledWith(
      "textures/base.png",
      undefined
    );

    assetManager.request("material", "asset:mat");
    assetManager.request("texture", "asset:base");

    expect(materialLoader.loader.load).toHaveBeenCalledTimes(1);
    expect(textureLoader.loader.load).toHaveBeenCalledTimes(1);
    expect(
      assetManager.peek(AssetManager.cacheKey("material", "asset:mat"))
        ?.refCount
    ).toBe(2);
    expect(
      assetManager.peek(AssetManager.cacheKey("texture", "asset:base"))
        ?.refCount
    ).toBe(2);

    warmup.release();
    expect(
      assetManager.peek(AssetManager.cacheKey("material", "asset:mat"))
        ?.refCount
    ).toBe(1);
  });
});
