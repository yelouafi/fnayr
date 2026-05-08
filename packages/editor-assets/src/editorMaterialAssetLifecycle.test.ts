import { describe, expect, it, vi } from "vitest";
import { AssetManager } from "@fnayr/assets";
import { createWorld, defineSchema, s } from "@fnayr/ecs";
import type { EcsWorld } from "@fnayr/ecs";
import { Hierarchy } from "@fnayr/ecs";
import { MeshRenderer } from "@fnayr/three-engine";
import { AssetManifestStore } from "./AssetManifestStore";
import { AssetUriResolver } from "./AssetUriResolver";
import {
  captureEntityEditorGeneratedMaterialAssets,
  cleanupEditorGeneratedMaterialAsset,
  editorGeneratedMaterialMeta,
  restoreEditorGeneratedMaterialAsset,
} from "./editorMaterialAssetLifecycle";
import type { ProjectFolder } from "./ProjectFolder";

const Meta = defineSchema(
  s.object({
    name: s.string({ default: "" }),
  })
);

const testRegistry = {
  Meta,
  MeshRenderer,
} as const;

function makeProjectFolder(files: Record<string, string>): ProjectFolder {
  return {
    isOpen: true,
    getFile: vi.fn(async (path: string) => {
      const text = files[path];
      if (text === undefined) {
        throw new Error("Not found");
      }
      return new File([text], path, { type: "application/json" });
    }),
    writeTextFile: vi.fn(async (path: string, text: string) => {
      files[path] = text;
    }),
    deleteFile: vi.fn(async (path: string) => {
      delete files[path];
    }),
    createObjectURL: vi.fn((path: string) => `/api/assets/file/${path}`),
    subscribe: vi.fn(() => () => {}),
    getSnapshot: vi.fn(() => 0),
  } as unknown as ProjectFolder;
}

function makeHarness(files: Record<string, string>) {
  const world = createWorld(testRegistry);
  const hierarchy = new Hierarchy(world);
  const projectFolder = makeProjectFolder(files);
  const assetManifestStore = new AssetManifestStore(
    projectFolder,
    new AssetManager(),
    new AssetUriResolver(projectFolder)
  );
  return { world, hierarchy, projectFolder, assetManifestStore };
}

function addGeneratedMaterialEntry(
  assetManifestStore: AssetManifestStore,
  options: { cleanupOnUnused?: boolean; protected?: boolean } = {
    cleanupOnUnused: true,
  }
) {
  return assetManifestStore.upsertImportedAsset({
    uri: "materials/generated.material.json",
    type: "material",
    label: "Generated Material",
    meta: editorGeneratedMaterialMeta("texture-drop", options),
  });
}

function createMaterialEntity(
  world: EcsWorld<typeof testRegistry>,
  name: string,
  uri: string
): number {
  const entity = world.createEntity();
  world.setComponent(entity, "Meta", { name });
  world.setComponent(entity, "MeshRenderer", {
    geometry: { kind: "plane", width: 1, height: 1 },
    material: {
      kind: "material",
      type: "material",
      uri,
    },
    castShadow: false,
    receiveShadow: false,
  });
  return entity;
}

describe("editor material asset lifecycle", () => {
  it("cleans up unused disposable generated material assets", async () => {
    const files: Record<string, string> = {
      "materials/generated.material.json": '{"material":{"kind":"standard"}}',
    };
    const { world, projectFolder, assetManifestStore } = makeHarness(files);
    const entry = addGeneratedMaterialEntry(assetManifestStore);
    const entity = createMaterialEntity(
      world,
      "Dropped Texture",
      assetManifestStore.stableUriForEntry(entry)
    );
    const snapshot = await captureEntityEditorGeneratedMaterialAssets({
      world,
      hierarchy: new Hierarchy(world),
      projectFolder,
      assetManifestStore,
      entity,
    });
    world.destroyEntity(entity);

    await expect(
      cleanupEditorGeneratedMaterialAsset({
        world,
        projectFolder,
        assetManifestStore,
        snapshot: snapshot[0]!,
      })
    ).resolves.toBe(true);

    expect(projectFolder.deleteFile).toHaveBeenCalledWith(
      "materials/generated.material.json"
    );
    expect(files["materials/generated.material.json"]).toBeUndefined();
    expect(
      assetManifestStore.getEntryByUri("materials/generated.material.json")
    ).toBeUndefined();
  });

  it("keeps generated materials that still have scene references", async () => {
    const files: Record<string, string> = {
      "materials/generated.material.json": '{"material":{"kind":"standard"}}',
    };
    const { world, projectFolder, assetManifestStore } = makeHarness(files);
    const entry = addGeneratedMaterialEntry(assetManifestStore);
    const uri = assetManifestStore.stableUriForEntry(entry);
    const deleted = createMaterialEntity(world, "Deleted", uri);
    createMaterialEntity(world, "Shared", uri);
    const [snapshot] = await captureEntityEditorGeneratedMaterialAssets({
      world,
      hierarchy: new Hierarchy(world),
      projectFolder,
      assetManifestStore,
      entity: deleted,
    });
    world.destroyEntity(deleted);

    await expect(
      cleanupEditorGeneratedMaterialAsset({
        world,
        projectFolder,
        assetManifestStore,
        snapshot,
      })
    ).resolves.toBe(false);

    expect(projectFolder.deleteFile).not.toHaveBeenCalled();
    expect(
      assetManifestStore.getEntryByUri("materials/generated.material.json")
    ).toBeDefined();
  });

  it("does not clean protected or user-authored materials", async () => {
    const files: Record<string, string> = {
      "materials/generated.material.json": '{"material":{"kind":"standard"}}',
    };
    const { world, projectFolder, assetManifestStore } = makeHarness(files);
    const entry = addGeneratedMaterialEntry(assetManifestStore, {
      protected: true,
    });
    const snapshot = {
      path: entry.uri,
      stableUri: assetManifestStore.stableUriForEntry(entry),
      text: files[entry.uri],
      entry,
    };

    await expect(
      cleanupEditorGeneratedMaterialAsset({
        world,
        projectFolder,
        assetManifestStore,
        snapshot,
      })
    ).resolves.toBe(false);

    expect(projectFolder.deleteFile).not.toHaveBeenCalled();
  });

  it("restores deleted generated material asset snapshots", async () => {
    const files: Record<string, string> = {};
    const { projectFolder, assetManifestStore } = makeHarness(files);
    const entry = assetManifestStore.upsertImportedAsset({
      uri: "materials/generated.material.json",
      type: "material",
      label: "Generated Material",
      meta: editorGeneratedMaterialMeta("texture-drop", {
        cleanupOnUnused: true,
      }),
    });
    assetManifestStore.removeEntriesByUri(entry.uri);

    await restoreEditorGeneratedMaterialAsset({
      projectFolder,
      assetManifestStore,
      snapshot: {
        path: entry.uri,
        stableUri: assetManifestStore.stableUriForEntry(entry),
        text: '{"material":{"kind":"standard"}}',
        entry,
      },
    });

    expect(files["materials/generated.material.json"]).toBe(
      '{"material":{"kind":"standard"}}'
    );
    expect(
      assetManifestStore.getEntryByUri("materials/generated.material.json")
    ).toMatchObject({
      label: "Generated Material",
      meta: {
        editorGenerated: true,
        cleanupOnUnused: true,
      },
    });
  });
});
