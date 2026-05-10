import { describe, expect, it, vi } from "vitest";
import { AssetManager } from "@fnayr/assets";
import {
  createWorld,
  defineSchema,
  s,
  type EcsWorld,
} from "@fnayr/ecs";
import type { EditorCommand } from "@fnayr/editor-core";
import { AssetManifestStore } from "./AssetManifestStore";
import { AssetUriResolver } from "./AssetUriResolver";
import type { ProjectFolder } from "./ProjectFolder";
import {
  clearProjectAssetReferences,
  deleteProjectAsset,
  getAssetUrisForFile,
  moveProjectAsset,
  replaceProjectAssetReferences,
} from "./assetOperations";

const MaterialRef = defineSchema(
  s.object({
    kind: s.string(),
    type: s.string(),
    uri: s.string(),
  })
);

const MaterialHolder = defineSchema(
  s.object({
    material: MaterialRef,
  })
);

const registry = { MaterialHolder } as const;
type Registry = typeof registry;

function makeProjectFolder(): ProjectFolder {
  return {
    isOpen: true,
    renameFile: vi.fn(async () => {}),
    deleteFile: vi.fn(async () => {}),
    getFile: vi.fn(),
    writeTextFile: vi.fn(async () => {}),
    createObjectURL: vi.fn((path: string) => `/api/assets/file/${path}`),
    subscribe: vi.fn(() => () => {}),
    getSnapshot: vi.fn(() => 0),
  } as unknown as ProjectFolder;
}

function makeHarness(): {
  world: EcsWorld<Registry>;
  folder: ProjectFolder;
  store: AssetManifestStore;
} {
  const world = createWorld(registry);
  const folder = makeProjectFolder();
  const store = new AssetManifestStore(
    folder,
    new AssetManager(),
    new AssetUriResolver(folder)
  );
  store.setManifest({
    version: 1,
    assets: [
      {
        id: "materials-box-material",
        type: "material",
        uri: "materials/box.material.json",
        label: "Box Material",
        tags: [],
        dependencies: [],
        meta: {},
      },
    ],
  });
  return { world, folder, store };
}

function createMaterialEntity(
  world: EcsWorld<Registry>,
  uri: string
): number {
  const entity = world.createEntity();
  world.setComponent(entity, "MaterialHolder", {
    material: {
      kind: "material",
      type: "material",
      uri,
    },
  });
  return entity;
}

function executeCommand(command: EditorCommand | null | undefined): boolean {
  if (!command) {
    return false;
  }
  command.execute();
  return true;
}

describe("asset operations", () => {
  it("returns raw and stable URIs for cataloged files", () => {
    const { store } = makeHarness();

    expect(getAssetUrisForFile(store, "materials/box.material.json")).toEqual([
      "materials/box.material.json",
      "asset:materials-box-material",
    ]);
  });

  it("moves a file, preserves the stable manifest id, rewrites raw scene refs, and reloads both identities", async () => {
    const { world, folder, store } = makeHarness();
    const rawEntity = createMaterialEntity(world, "materials/box.material.json");
    const stableEntity = createMaterialEntity(
      world,
      "asset:materials-box-material"
    );
    const thumbnailCache = { invalidate: vi.fn() };
    const reloadAsset = vi.fn();

    const result = await moveProjectAsset(
      {
        world,
        projectFolder: folder,
        assetManifestStore: store,
        thumbnailCache,
        executeCommand,
        reloadAsset,
      },
      "materials/box.material.json",
      "materials/red"
    );

    expect(folder.renameFile).toHaveBeenCalledWith(
      "materials/box.material.json",
      "materials/red"
    );
    expect(folder.writeTextFile).toHaveBeenCalledWith(
      "assets/asset-manifest.json",
      expect.any(String),
      "application/json"
    );
    expect(store.getEntry("materials-box-material")).toMatchObject({
      uri: "materials/red",
      label: "Red",
    });
    expect(
      world.getComponent(rawEntity, "MaterialHolder")?.material.uri
    ).toBe("materials/red");
    expect(
      world.getComponent(stableEntity, "MaterialHolder")?.material.uri
    ).toBe("asset:materials-box-material");
    expect(thumbnailCache.invalidate).toHaveBeenCalledWith(
      "materials/box.material.json"
    );
    expect(thumbnailCache.invalidate).toHaveBeenCalledWith("materials/red");
    expect(reloadAsset).toHaveBeenCalledWith("material", [
      "materials/box.material.json",
      "asset:materials-box-material",
      "materials/red",
    ]);
    expect(result).toMatchObject({
      assetType: "material",
      manifestChanged: true,
      referencesChanged: true,
    });
  });

  it("rewrites stable and raw scene references through catalog identity", () => {
    const { world, store } = makeHarness();
    const rawEntity = createMaterialEntity(world, "materials/box.material.json");
    const stableEntity = createMaterialEntity(
      world,
      "asset:materials-box-material"
    );

    const replaced = replaceProjectAssetReferences(
      { world, assetManifestStore: store, executeCommand },
      "materials/box.material.json",
      "asset:materials-red"
    );

    expect(replaced.changed).toBe(true);
    expect(
      world.getComponent(rawEntity, "MaterialHolder")?.material.uri
    ).toBe("asset:materials-red");
    expect(
      world.getComponent(stableEntity, "MaterialHolder")?.material.uri
    ).toBe("asset:materials-red");

    const cleared = clearProjectAssetReferences(
      { world, assetManifestStore: store, executeCommand },
      "materials/box.material.json"
    );

    expect(cleared.changed).toBe(false);
  });

  it("deletes files, removes catalog entries, and reloads previous identities", async () => {
    const { world, folder, store } = makeHarness();
    const reloadAsset = vi.fn();
    const thumbnailCache = { invalidate: vi.fn() };

    const result = await deleteProjectAsset(
      {
        world,
        projectFolder: folder,
        assetManifestStore: store,
        thumbnailCache,
        reloadAsset,
      },
      "materials/box.material.json"
    );

    expect(folder.deleteFile).toHaveBeenCalledWith(
      "materials/box.material.json"
    );
    expect(thumbnailCache.invalidate).toHaveBeenCalledWith(
      "materials/box.material.json"
    );
    expect(store.getEntry("materials-box-material")).toBeUndefined();
    expect(folder.writeTextFile).toHaveBeenCalledWith(
      "assets/asset-manifest.json",
      expect.any(String),
      "application/json"
    );
    expect(reloadAsset).toHaveBeenCalledWith("material", [
      "materials/box.material.json",
      "asset:materials-box-material",
    ]);
    expect(result).toMatchObject({
      assetType: "material",
      manifestChanged: true,
    });
  });
});
