import { describe, expect, it } from "vitest";
import { FNAYR_ASSET_MIME, assetTypeDragMime } from "@fnayr/editor-assets";
import {
  assetPathInFolder,
  assetDropPayloadFromEditorSource,
  editorDragIntentFromDataTransfer,
  resolveEditorDropAction,
} from "./editorDropActions";

function dataTransfer({
  data = {},
  filesLength = 0,
  types = Object.keys(data),
}: {
  data?: Record<string, string>;
  filesLength?: number;
  types?: string[];
}) {
  return {
    files: { length: filesLength },
    getData: (type: string) => data[type] ?? "",
    types,
  };
}

describe("editor drop actions", () => {
  it("converts editor asset sources back to drop payloads", () => {
    expect(
      assetDropPayloadFromEditorSource({
        path: "models/robot.glb",
        uri: "asset:models-robot",
        assetType: "glb",
        sub: "node/Robot",
        label: "Robot",
      })
    ).toEqual({
      path: "models/robot.glb",
      uri: "asset:models-robot",
      type: "glb",
      sub: "node/Robot",
      label: "Robot",
    });
  });

  it("adapts browser data transfer payloads into editor drag intent", () => {
    const target = {
      kind: "asset-ref" as const,
      effect: "assign" as const,
      label: "Assign texture",
      valid: true,
    };

    expect(
      editorDragIntentFromDataTransfer(
        dataTransfer({
          data: {
            [FNAYR_ASSET_MIME]: JSON.stringify({
              path: "textures/albedo.png",
              uri: "asset:textures-albedo",
              type: "texture",
              label: "Albedo",
            }),
          },
        }),
        target
      )
    ).toEqual({
      kind: "asset",
      source: "data-transfer",
      path: "textures/albedo.png",
      uri: "asset:textures-albedo",
      assetType: "texture",
      label: "Albedo",
      effect: "copy",
      target,
    });

    expect(
      editorDragIntentFromDataTransfer(
        dataTransfer({
          filesLength: 1,
          types: ["Files"],
        }),
        target
      )
    ).toEqual({
      kind: "external-file",
      source: "os",
      label: "Assign texture",
      effect: "copy",
      target,
    });

    expect(
      editorDragIntentFromDataTransfer(
        dataTransfer({
          data: {
            [assetTypeDragMime("material")!]: "1",
          },
        }),
        target
      )
    ).toMatchObject({
      kind: "asset",
      assetType: "material",
      target,
    });
  });

  it("resolves asset browser imports and moves", () => {
    expect(assetPathInFolder("textures/albedo.png", "materials")).toBe(
      "materials/albedo.png"
    );
    expect(assetPathInFolder("textures/albedo.png", "")).toBe("albedo.png");

    expect(
      resolveEditorDropAction({
        kind: "external-file",
        source: "os",
        target: {
          kind: "asset-browser-root",
          effect: "copy",
          label: "Import files",
          valid: true,
        },
      })
    ).toEqual({
      kind: "import-assets",
      effect: "copy",
      label: "Import files",
    });

    expect(
      resolveEditorDropAction({
        kind: "asset",
        source: "asset-browser",
        path: "textures/albedo.png",
        uri: "asset:textures-albedo",
        assetType: "texture",
        target: {
          kind: "asset-browser-folder",
          path: "materials",
          effect: "move",
          label: "Move to materials",
          valid: true,
        },
      })
    ).toEqual({
      kind: "move-asset",
      sourcePath: "textures/albedo.png",
      targetFolderPath: "materials",
      targetPath: "materials/albedo.png",
      effect: "move",
      label: "Move to materials",
    });
  });

  it("resolves inspector assignment targets", () => {
    const assetIntent = {
      kind: "asset" as const,
      source: "asset-browser",
      path: "materials/paint.material.json",
      uri: "asset:materials-paint",
      assetType: "material",
      label: "Paint",
    };

    expect(
      resolveEditorDropAction({
        ...assetIntent,
        target: {
          kind: "asset-ref",
          effect: "assign",
          label: "Assign model",
          valid: true,
        },
      })
    ).toMatchObject({
      kind: "assign-asset-ref",
      asset: {
        path: "materials/paint.material.json",
        uri: "asset:materials-paint",
        assetType: "material",
        label: "Paint",
      },
      effect: "assign",
    });

    expect(
      resolveEditorDropAction({
        ...assetIntent,
        target: {
          kind: "material-slot",
          effect: "assign",
          label: "Assign material asset",
          valid: true,
        },
      })
    ).toMatchObject({
      kind: "assign-material-slot",
      asset: {
        uri: "asset:materials-paint",
      },
      effect: "assign",
    });

    expect(
      resolveEditorDropAction({
        kind: "asset",
        source: "asset-browser",
        path: "textures/albedo.png",
        uri: "asset:textures-albedo",
        assetType: "texture",
        target: {
          kind: "texture-slot",
          effect: "assign",
          label: "Assign texture",
          valid: true,
        },
      })
    ).toMatchObject({
      kind: "assign-texture-slot",
      asset: {
        uri: "asset:textures-albedo",
        assetType: "texture",
      },
      effect: "assign",
    });

    expect(
      resolveEditorDropAction({
        kind: "external-file",
        source: "os",
        label: "Assign texture",
        effect: "copy",
        target: {
          kind: "texture-slot",
          effect: "assign",
          label: "Assign texture",
          valid: true,
        },
      })
    ).toEqual({
      kind: "import-external-file",
      targetKind: "texture-slot",
      effect: "assign",
      label: "Assign texture",
    });
  });

  it("resolves viewport and hierarchy asset drops", () => {
    const modelIntent = {
      kind: "asset" as const,
      source: "asset-browser",
      path: "models/robot.glb",
      uri: "asset:models-robot",
      assetType: "glb",
      label: "Robot",
    };

    expect(
      resolveEditorDropAction({
        ...modelIntent,
        target: {
          kind: "viewport",
          effect: "create",
          label: "Create model",
          valid: true,
        },
      })
    ).toMatchObject({
      kind: "create-entity-from-asset",
      target: "viewport",
      effect: "create",
      asset: { uri: "asset:models-robot" },
    });

    expect(
      resolveEditorDropAction({
        ...modelIntent,
        target: {
          kind: "viewport",
          entity: 12,
          effect: "assign",
          label: "Assign model",
          valid: true,
        },
      })
    ).toMatchObject({
      kind: "assign-asset-to-entity",
      target: "viewport",
      entity: 12,
      effect: "assign",
    });

    expect(
      resolveEditorDropAction({
        ...modelIntent,
        target: {
          kind: "hierarchy-entity",
          entity: 7,
          effect: "create",
          label: "Create child model",
          valid: true,
        },
      })
    ).toMatchObject({
      kind: "create-entity-from-asset",
      target: "hierarchy",
      parent: 7,
      effect: "create",
    });
  });

  it("resolves hierarchy entity movement", () => {
    expect(
      resolveEditorDropAction({
        kind: "entity",
        source: "hierarchy",
        entity: 2,
        entities: [2, 3],
        target: {
          kind: "hierarchy-root",
          effect: "move",
          label: "Move to root",
          valid: true,
        },
      })
    ).toEqual({
      kind: "reparent-entity",
      entities: [2, 3],
      effect: "move",
      label: "Move to root",
    });

    expect(
      resolveEditorDropAction({
        kind: "entity",
        source: "hierarchy",
        entity: 2,
        target: {
          kind: "hierarchy-entity",
          entity: 10,
          position: "inside",
          effect: "move",
          label: "Move inside Parent",
          valid: true,
        },
      })
    ).toEqual({
      kind: "reparent-entity",
      entities: [2],
      parent: 10,
      effect: "move",
      label: "Move inside Parent",
    });

    expect(
      resolveEditorDropAction({
        kind: "entity",
        source: "hierarchy",
        entity: 2,
        target: {
          kind: "hierarchy-entity",
          entity: 10,
          position: "after",
          effect: "move",
          label: "Move after Target",
          valid: true,
        },
      })
    ).toEqual({
      kind: "reorder-entity",
      entities: [2],
      targetEntity: 10,
      position: "after",
      effect: "move",
      label: "Move after Target",
    });
  });

  it("returns explicit none actions for incomplete or invalid drag state", () => {
    expect(resolveEditorDropAction(null)).toEqual({
      kind: "none",
      reason: "missing-intent",
    });
    expect(
      resolveEditorDropAction({
        kind: "asset",
        source: "asset-browser",
        uri: "asset:textures-albedo",
      })
    ).toEqual({ kind: "none", reason: "missing-target" });
    expect(
      resolveEditorDropAction({
        kind: "asset",
        source: "asset-browser",
        uri: "asset:textures-albedo",
        target: {
          kind: "asset-ref",
          effect: "assign",
          label: "Assign asset",
          valid: false,
        },
      })
    ).toEqual({ kind: "none", reason: "invalid-target" });
    expect(
      resolveEditorDropAction({
        kind: "asset",
        source: "asset-browser",
        uri: "asset:textures-albedo",
        target: {
          kind: "asset-browser-folder",
          path: "materials",
          effect: "move",
          label: "Move to materials",
          valid: true,
        },
      })
    ).toEqual({ kind: "none", reason: "missing-source" });
  });
});
