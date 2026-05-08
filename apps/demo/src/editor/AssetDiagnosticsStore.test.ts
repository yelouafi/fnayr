import { describe, expect, it, vi } from "vitest";
import { AssetManager, type SlotEntry } from "@fnayr/assets";
import type { AssetManifestStore } from "@fnayr/editor-assets";
import { AssetDiagnosticsStore } from "./AssetDiagnosticsStore";

function manifestStore(
  resolveCatalogUri: (uri: string) => string = (uri) => uri
): AssetManifestStore {
  return { resolveCatalogUri } as unknown as AssetManifestStore;
}

function slot(input: Partial<SlotEntry> = {}): SlotEntry {
  return {
    key: "texture::asset:textures-albedo",
    componentType: "MeshRenderer",
    path: ["material", "baseColorTexture"],
    pathKey: "material.baseColorTexture",
    type: "texture",
    uri: "asset:textures-albedo",
    version: 0,
    status: "pending",
    clearOnPending: false,
    ...input,
  };
}

async function settleAssetLoad(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("AssetDiagnosticsStore", () => {
  it("reports loading and ready asset slots with resolved catalog URIs", async () => {
    const assetManager = new AssetManager();
    assetManager.registerLoader("texture", {
      load: vi.fn(async () => ({ texture: "ok" })),
      dispose: vi.fn(),
    });
    const slots = new Map<string, SlotEntry>();
    const entry = assetManager.request("texture", "asset:textures-albedo");
    slots.set("1:MeshRenderer:material.baseColorTexture", slot());
    const store = new AssetDiagnosticsStore({
      slots,
      assetManager,
      assetManifestStore: manifestStore((uri) =>
        uri === "asset:textures-albedo" ? "textures/albedo.png" : uri
      ),
      retryFailed: vi.fn(),
    });

    expect(store.getEntityDiagnostics(1)).toMatchObject([
      {
        status: "loading",
        cacheStatus: "loading",
        resolvedUri: "textures/albedo.png",
        refCount: 1,
      },
    ]);

    await settleAssetLoad();
    expect(entry.status).toBe("ready");
    slots.get("1:MeshRenderer:material.baseColorTexture")!.status = "active";

    expect(store.getEntityDiagnostics(1)).toMatchObject([
      {
        status: "ready",
        cacheStatus: "ready",
        error: null,
      },
    ]);
  });

  it("reports failed slots with loader and manifest errors", async () => {
    const assetManager = new AssetManager();
    assetManager.registerLoader("glb", {
      load: vi.fn(async () => {
        throw new Error("not a glb");
      }),
      dispose: vi.fn(),
    });
    assetManager.request("glb", "asset:models-bad");
    await settleAssetLoad();

    const slots = new Map<string, SlotEntry>([
      [
        "2:ModelRenderer:asset",
        slot({
          key: "glb::asset:models-bad",
          componentType: "ModelRenderer",
          path: ["asset"],
          pathKey: "asset",
          type: "glb",
          uri: "asset:models-bad",
          status: "failed",
        }),
      ],
      [
        "3:ModelRenderer:asset",
        slot({
          key: "glb::asset:models-missing",
          componentType: "ModelRenderer",
          path: ["asset"],
          pathKey: "asset",
          type: "glb",
          uri: "asset:models-missing",
          status: "failed",
        }),
      ],
    ]);
    const store = new AssetDiagnosticsStore({
      slots,
      assetManager,
      assetManifestStore: manifestStore(),
      retryFailed: vi.fn(),
    });

    expect(store.getEntityDiagnostics(2)).toMatchObject([
      {
        status: "error",
        cacheStatus: "error",
        error: "not a glb",
      },
    ]);
    expect(store.getEntityDiagnostics(3)).toMatchObject([
      {
        status: "error",
        cacheStatus: "missing",
        error: "No manifest entry for asset:models-missing",
      },
    ]);
  });

  it("queries diagnostics by status, stable URI, resolved URI, and sub-asset", () => {
    const assetManager = new AssetManager();
    const slots = new Map<string, SlotEntry>([
      [
        "1:ModelRenderer:asset",
        slot({
          key: "glb::asset:models-robot",
          componentType: "ModelRenderer",
          path: ["asset"],
          pathKey: "asset",
          type: "glb",
          uri: "asset:models-robot",
          sub: "node/RobotRoot",
          status: "pending",
        }),
      ],
      [
        "2:MeshRenderer:material.baseColorTexture",
        slot({
          key: "",
          componentType: "MeshRenderer",
          path: ["material", "baseColorTexture"],
          pathKey: "material.baseColorTexture",
          type: "texture",
          uri: "asset:textures-missing",
          status: "failed",
        }),
      ],
    ]);
    const store = new AssetDiagnosticsStore({
      slots,
      assetManager,
      assetManifestStore: manifestStore((uri) =>
        uri === "asset:models-robot" ? "models/robot.glb" : uri
      ),
      retryFailed: vi.fn(),
    });

    expect(store.getAllDiagnostics()).toHaveLength(2);
    expect(store.getDiagnosticsByStatus("loading")).toMatchObject([
      {
        entity: 1,
        uri: "asset:models-robot",
        resolvedUri: "models/robot.glb",
      },
    ]);
    expect(store.getDiagnosticsByStatus("error")).toMatchObject([
      {
        entity: 2,
        uri: "asset:textures-missing",
      },
    ]);
    expect(store.getDiagnosticsForUri("asset:models-robot")).toHaveLength(1);
    expect(store.getDiagnosticsForUri("models/robot.glb")).toHaveLength(1);
    expect(
      store.getDiagnosticsForUris(["models/robot.glb"], {
        sub: "node/RobotRoot",
      })
    ).toHaveLength(1);
    expect(
      store.getDiagnosticsForUris(["models/robot.glb"], {
        sub: "mesh/RobotMesh",
      })
    ).toHaveLength(0);
  });

  it("notifies subscribers on signature changes and retries failed slots", () => {
    const assetManager = new AssetManager();
    const retryFailed = vi.fn();
    const slots = new Map<string, SlotEntry>([
      [
        "4:ModelRenderer:asset",
        slot({
          key: "",
          componentType: "ModelRenderer",
          path: ["asset"],
          pathKey: "asset",
          type: "glb",
          uri: "asset:models-retry",
          status: "failed",
        }),
      ],
    ]);
    const store = new AssetDiagnosticsStore({
      slots,
      assetManager,
      assetManifestStore: manifestStore(),
      retryFailed,
    });
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    store.tick();
    store.tick();
    expect(listener).toHaveBeenCalledTimes(1);

    const diagnostic = store.getEntityDiagnostics(4)[0];
    store.retry(diagnostic);
    expect(retryFailed).toHaveBeenCalledWith("glb::asset:models-retry");
    expect(listener).toHaveBeenCalledTimes(1);

    slots.get("4:ModelRenderer:asset")!.status = "pending";
    store.tick();
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
  });
});
