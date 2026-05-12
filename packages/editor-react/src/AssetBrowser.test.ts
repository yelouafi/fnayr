import { describe, expect, it, vi } from "vitest";
import { AssetManager } from "@fnayr/assets";
import {
  AssetManifestStore,
  AssetUriResolver,
  type AssetDiagnostic,
  type ProjectFolder,
  type TreeNode,
} from "@fnayr/editor-assets";
import {
  buildFolderOptions,
  createFolderBreadcrumbs,
  getAssetBrowserDropIndicatorState,
  getDiagnosticsForAssetUris,
  normalizeAssetMovePath,
  normalizeAssetRenamePath,
  virtualGltfFolderPath,
} from "./AssetBrowser";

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

describe("AssetBrowser helpers", () => {
  it("builds project folders and GLB virtual folders from manifest metadata", () => {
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
          meta: {
            gltf: {
              version: 1,
              subAssets: [
                {
                  id: "node/Root",
                  kind: "node",
                  index: 0,
                  label: "Root",
                  mesh: 0,
                },
                {
                  id: "mesh/Body",
                  kind: "mesh",
                  index: 0,
                  label: "Body",
                  materialIndices: [0],
                },
                {
                  id: "ignored/Unsupported",
                  kind: "unsupported",
                  index: 0,
                  label: "Unsupported",
                },
              ],
            },
          },
        },
      ],
    });
    const tree: TreeNode[] = [
      {
        kind: "directory",
        name: "models",
        path: "models",
        children: [
          {
            kind: "file",
            name: "Soldier.glb",
            path: "models/Soldier.glb",
          },
        ],
      },
      {
        kind: "directory",
        name: "textures",
        path: "textures",
        children: [
          {
            kind: "file",
            name: "ground.png",
            path: "textures/ground.png",
          },
        ],
      },
    ];

    const options = buildFolderOptions(tree, store, 1);
    const virtualFolder = options.find(
      (option) => option.path === virtualGltfFolderPath("models/Soldier.glb")
    );

    expect(options.find((option) => option.path === "models")).toMatchObject({
      depth: 1,
      fileCount: 1,
      parentPath: "",
    });
    expect(virtualFolder).toMatchObject({
      name: "Soldier.glb",
      depth: 2,
      fileCount: 2,
      parentPath: "models",
      sourcePath: "models/Soldier.glb",
      sourceName: "Soldier.glb",
      virtualKind: "glb",
    });
    expect(virtualFolder?.children).toEqual([
      expect.objectContaining({
        kind: "gltf-subasset",
        path: "models/Soldier.glb#node/Root",
        name: "Root",
        parentPath: "models/Soldier.glb",
        stableUri: "asset:models-soldier",
      }),
      expect.objectContaining({
        kind: "gltf-subasset",
        path: "models/Soldier.glb#mesh/Body",
        name: "Body",
        parentPath: "models/Soldier.glb",
        stableUri: "asset:models-soldier",
      }),
    ]);
    expect(
      createFolderBreadcrumbs(virtualFolder!, "assets").map(
        (crumb) => crumb.label
      )
    ).toEqual(["assets", "models", "Soldier.glb"]);
  });

  it("only creates GLB virtual folders when the manifest has subasset metadata", () => {
    const store = makeAssetManifestStore();
    const tree: TreeNode[] = [
      {
        kind: "directory",
        name: "models",
        path: "models",
        children: [
          {
            kind: "file",
            name: "Plain.glb",
            path: "models/Plain.glb",
          },
        ],
      },
    ];

    expect(
      buildFolderOptions(tree, store, 1).some(
        (option) => option.path === virtualGltfFolderPath("models/Plain.glb")
      )
    ).toBe(false);
  });

  it("matches diagnostics by file URI, stable URI, resolved URI, and subasset", () => {
    const matchingStable = diagnostic({ sub: "mesh/Body" });
    const matchingResolved = diagnostic({
      uri: "models/Soldier.glb",
      resolvedUri: "asset:models-soldier",
      sub: "mesh/Body",
    });
    const wrongUri = diagnostic({
      uri: "textures/ground.png",
      resolvedUri: "textures/ground.png",
      sub: "mesh/Body",
    });
    const wrongSub = diagnostic({ sub: "mesh/Rifle" });

    expect(
      getDiagnosticsForAssetUris(
        [matchingStable, matchingResolved, wrongUri, wrongSub],
        ["models/Soldier.glb", "asset:models-soldier"],
        "mesh/Body"
      )
    ).toEqual([matchingStable, matchingResolved]);
    expect(
      getDiagnosticsForAssetUris(
        [matchingStable],
        ["models/Soldier.glb", "asset:models-soldier"]
      )
    ).toEqual([matchingStable]);
  });

  it("normalizes asset rename and move prompt values", () => {
    expect(normalizeAssetMovePath("textures/old.png", "new.png")).toBe(
      "textures/new.png"
    );
    expect(
      normalizeAssetMovePath("textures/old.png", "materials/new.material.json")
    ).toBe("materials/new.material.json");
    expect(normalizeAssetMovePath("textures/old.png", "textures/old.png")).toBe(
      null
    );
    expect(normalizeAssetMovePath("textures/old.png", "../bad.png")).toBeNull();
  });

  it("normalizes inline asset rename values as filenames only", () => {
    expect(normalizeAssetRenamePath("textures/old.png", "new.png")).toBe(
      "textures/new.png"
    );
    expect(
      normalizeAssetRenamePath("textures/old.png", "textures/new.png")
    ).toBeNull();
    expect(
      normalizeAssetRenamePath("textures/old.png", "../bad.png")
    ).toBeNull();
    expect(normalizeAssetRenamePath("textures/old.png", "old.png")).toBeNull();
  });

  it("derives drop indicators from asset-browser drag intent targets", () => {
    expect(
      getAssetBrowserDropIndicatorState({
        kind: "external-file",
        source: "os",
        target: {
          kind: "asset-browser-root",
          effect: "copy",
          label: "Import files",
          valid: true,
        },
      })
    ).toEqual({ importDropActive: true, moveDropTargetPath: null });

    expect(
      getAssetBrowserDropIndicatorState({
        kind: "asset",
        source: "asset-browser",
        path: "textures/albedo.png",
        target: {
          kind: "asset-browser-folder",
          path: "materials",
          effect: "move",
          label: "Move to materials",
          valid: true,
        },
      })
    ).toEqual({ importDropActive: false, moveDropTargetPath: "materials" });

    expect(
      getAssetBrowserDropIndicatorState({
        kind: "asset",
        source: "asset-browser",
        path: "textures/albedo.png",
        target: {
          kind: "asset-browser-folder",
          effect: "move",
          label: "Move to Assets",
          valid: true,
        },
      })
    ).toEqual({ importDropActive: false, moveDropTargetPath: "" });

    expect(
      getAssetBrowserDropIndicatorState({
        kind: "asset",
        source: "asset-browser",
        path: "textures/albedo.png",
        target: {
          kind: "asset-ref",
          effect: "copy",
          label: "Use asset",
          valid: true,
        },
      })
    ).toEqual({ importDropActive: false, moveDropTargetPath: null });

    expect(
      getAssetBrowserDropIndicatorState({
        kind: "asset",
        source: "asset-browser",
        path: "textures/albedo.png",
        target: {
          kind: "asset-browser-folder",
          path: "materials",
          effect: "move",
          label: "Move to materials",
          valid: false,
        },
      })
    ).toEqual({ importDropActive: false, moveDropTargetPath: null });
  });
});
