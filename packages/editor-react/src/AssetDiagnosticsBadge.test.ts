import { describe, expect, it, vi } from "vitest";
import { AssetManager } from "@fnayr/assets";
import {
  AssetManifestStore,
  AssetUriResolver,
  type AssetDiagnostic,
  type ProjectFolder,
} from "@fnayr/editor-assets";
import {
  getAssetReferenceDisplay,
  getAssetReferenceUris,
  getDiagnosticsForAssetReference,
  formatAssetDiagnosticError,
  shouldShowAssetStatus,
} from "./AssetDiagnosticsBadge";

function makeProjectFolder(): ProjectFolder {
  return {
    isOpen: true,
    getFile: vi.fn(),
    writeTextFile: vi.fn(),
    createObjectURL: vi.fn((path: string) => `/api/assets/file/${path}`),
    subscribe: vi.fn(() => () => {}),
    getSnapshot: vi.fn(() => 0),
  } as unknown as ProjectFolder;
}

function makeAssetManifestStore(): AssetManifestStore {
  const folder = makeProjectFolder();
  return new AssetManifestStore(
    folder,
    new AssetManager(),
    new AssetUriResolver(folder)
  );
}

function diagnostic(input: Partial<AssetDiagnostic> = {}): AssetDiagnostic {
  return {
    entity: 1,
    componentType: "ModelRenderer",
    path: ["asset"],
    pathKey: "asset",
    label: "asset",
    key: "glb::models/Soldier.glb",
    type: "glb",
    uri: "asset:models-soldier",
    resolvedUri: "models/Soldier.glb",
    status: "ready",
    slotStatus: "active",
    cacheStatus: "ready",
    refCount: 1,
    error: null,
    ...input,
  };
}

describe("AssetDiagnosticsBadge helpers", () => {
  it("expands assigned asset references to stable and resolved manifest URIs", () => {
    const store = makeAssetManifestStore();
    store.setManifest({
      version: 1,
      assets: [
        {
          id: "models-soldier",
          type: "glb",
          uri: "models/Soldier.glb",
          label: "Soldier",
          tags: [],
          dependencies: [],
          meta: {},
        },
      ],
    });

    expect(getAssetReferenceUris(store, "asset:models-soldier")).toEqual([
      "asset:models-soldier",
      "models/Soldier.glb",
    ]);
    expect(getAssetReferenceUris(store, "models/Soldier.glb")).toEqual([
      "models/Soldier.glb",
      "asset:models-soldier",
    ]);
  });

  it("matches diagnostics through stable URI, resolved URI, and subasset", () => {
    const store = makeAssetManifestStore();
    store.setManifest({
      version: 1,
      assets: [
        {
          id: "models-soldier",
          type: "glb",
          uri: "models/Soldier.glb",
          label: "Soldier",
          tags: [],
          dependencies: [],
          meta: {},
        },
      ],
    });
    const matchingStable = diagnostic({ sub: "mesh/Body" });
    const matchingResolved = diagnostic({
      uri: "models/Soldier.glb",
      resolvedUri: "asset:models-soldier",
      sub: "mesh/Body",
    });
    const wrongSub = diagnostic({ sub: "mesh/Rifle" });

    expect(
      getDiagnosticsForAssetReference(
        [matchingStable, matchingResolved, wrongSub],
        store,
        "models/Soldier.glb",
        "mesh/Body"
      )
    ).toEqual([matchingStable, matchingResolved]);
  });

  it("formats stable asset refs with the catalog label and project path", () => {
    const store = makeAssetManifestStore();
    store.setManifest({
      version: 1,
      assets: [
        {
          id: "materials-box-material",
          type: "material",
          uri: "materials/red",
          label: "Red",
          tags: [],
          dependencies: [],
          meta: {},
        },
      ],
    });

    expect(
      getAssetReferenceDisplay(store, "asset:materials-box-material")
    ).toEqual({
      label: "Red",
      path: "materials/red",
      title: "Red\nmaterials/red\nStable id: asset:materials-box-material",
      uri: "asset:materials-box-material",
    });
  });

  it("treats ready asset status as non-visual", () => {
    expect(shouldShowAssetStatus("ready")).toBe(false);
    expect(shouldShowAssetStatus("loading")).toBe(true);
    expect(shouldShowAssetStatus("error")).toBe(true);
    expect(shouldShowAssetStatus(null)).toBe(false);
  });

  it("formats technical asset errors for authoring UI", () => {
    expect(
      formatAssetDiagnosticError('Unknown asset manifest id "materials-painted"')
    ).toBe("Missing asset reference");
    expect(formatAssetDiagnosticError("No manifest entry for asset:models-old"))
      .toBe("Missing asset reference");
    expect(
      formatAssetDiagnosticError(
        "Could not load asset:materials-painted from cache"
      )
    ).toBe("Could not load asset reference from cache");
  });
});
