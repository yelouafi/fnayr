import type {
  EditorDragEffect,
  EditorDragIntentValue,
  EditorDragIntentTarget,
  EditorDragTargetKind,
  EditorDragTargetPosition,
} from "@fnayr/editor-core";
import {
  draggedAssetPayloadFromDataTransfer,
  draggedAssetPayloadType,
  type DraggedAssetPayload,
} from "@fnayr/editor-assets";

export type EditorDroppedAssetSource = {
  path?: string;
  uri?: string;
  assetType?: string | null;
  sub?: string;
  label?: string;
};

export type EditorDragDataTransfer = Pick<DataTransfer, "getData" | "types"> & {
  files?: Pick<FileList, "length">;
};

export type EditorDragIntentFromDataTransferOptions = {
  source?: string;
  label?: string;
  effect?: EditorDragEffect;
};

export type EditorDropAction =
  | {
      kind: "none";
      reason:
        | "missing-intent"
        | "missing-target"
        | "invalid-target"
        | "missing-source"
        | "unsupported-target";
    }
  | {
      kind: "import-assets";
      effect: "copy";
      label?: string;
    }
  | {
      kind: "import-external-file";
      targetKind: Extract<
        EditorDragTargetKind,
        "asset-ref" | "texture-slot" | "viewport"
      >;
      targetEntity?: number;
      effect: EditorDragEffect;
      label?: string;
    }
  | {
      kind: "move-asset";
      sourcePath: string;
      targetFolderPath: string;
      targetPath: string;
      effect: "move";
      label?: string;
    }
  | {
      kind: "assign-asset-ref";
      asset: EditorDroppedAssetSource;
      effect: "assign";
      label?: string;
    }
  | {
      kind: "assign-material-slot";
      asset: EditorDroppedAssetSource;
      effect: "assign";
      label?: string;
    }
  | {
      kind: "assign-texture-slot";
      asset: EditorDroppedAssetSource;
      effect: "assign";
      label?: string;
    }
  | {
      kind: "assign-asset-to-entity";
      asset: EditorDroppedAssetSource;
      entity: number;
      target: "hierarchy" | "viewport";
      effect: "assign";
      label?: string;
    }
  | {
      kind: "create-entity-from-asset";
      asset: EditorDroppedAssetSource;
      parent?: number;
      target: "hierarchy" | "viewport";
      effect: "create";
      label?: string;
    }
  | {
      kind: "reparent-entity";
      entities: readonly number[];
      parent?: number;
      effect: "move";
      label?: string;
    }
  | {
      kind: "reorder-entity";
      entities: readonly number[];
      targetEntity: number;
      position: Exclude<EditorDragTargetPosition, "inside">;
      effect: "move";
      label?: string;
    };

function fileNameForPath(path: string): string {
  return path.split("/").pop() ?? path;
}

export function assetPathInFolder(
  sourcePath: string,
  folderPath: string
): string {
  return [folderPath, fileNameForPath(sourcePath)].filter(Boolean).join("/");
}

export function assetDropPayloadFromEditorSource(
  asset: EditorDroppedAssetSource
): DraggedAssetPayload {
  return {
    ...(asset.path ? { path: asset.path } : {}),
    ...(asset.uri ? { uri: asset.uri } : {}),
    ...(asset.sub ? { sub: asset.sub } : {}),
    ...(asset.label ? { label: asset.label } : {}),
    ...(asset.assetType !== undefined ? { type: asset.assetType } : {}),
  };
}

function hasExternalFiles(dataTransfer: EditorDragDataTransfer): boolean {
  return (
    Array.from(dataTransfer.types).includes("Files") ||
    (dataTransfer.files?.length ?? 0) > 0
  );
}

export function editorDragIntentFromDataTransfer(
  dataTransfer: EditorDragDataTransfer,
  target: EditorDragIntentTarget,
  options: EditorDragIntentFromDataTransferOptions = {}
): EditorDragIntentValue | null {
  if (hasExternalFiles(dataTransfer)) {
    return {
      kind: "external-file",
      source: options.source ?? "os",
      label: options.label ?? target.label,
      effect: options.effect ?? "copy",
      target,
    };
  }

  const payload = draggedAssetPayloadFromDataTransfer(dataTransfer);
  if (!payload) {
    return null;
  }

  const assetType = payload.type ?? draggedAssetPayloadType(payload);
  return {
    kind: "asset",
    source: options.source ?? "data-transfer",
    ...(payload.path ? { path: payload.path } : {}),
    ...(payload.uri ? { uri: payload.uri } : {}),
    ...(assetType !== undefined ? { assetType } : {}),
    ...(payload.sub ? { sub: payload.sub } : {}),
    label: options.label ?? payload.label ?? target.label,
    effect: options.effect ?? "copy",
    target,
  };
}

function none(reason: Extract<EditorDropAction, { kind: "none" }>["reason"]) {
  return { kind: "none", reason } as const;
}

function droppedAssetSource(
  intent: EditorDragIntentValue
): EditorDroppedAssetSource | null {
  if (intent.kind !== "asset") {
    return null;
  }
  const asset: EditorDroppedAssetSource = {
    ...(intent.path ? { path: intent.path } : {}),
    ...(intent.uri ? { uri: intent.uri } : {}),
    ...(intent.assetType !== undefined ? { assetType: intent.assetType } : {}),
    ...(intent.sub ? { sub: intent.sub } : {}),
    ...(intent.label ? { label: intent.label } : {}),
  };
  return asset.path || asset.uri ? asset : null;
}

function draggedEntities(intent: EditorDragIntentValue): readonly number[] {
  if (intent.kind !== "entity") {
    return [];
  }
  if (intent.entities && intent.entities.length > 0) {
    return intent.entities;
  }
  return intent.entity === undefined ? [] : [intent.entity];
}

export function resolveEditorDropAction(
  intent: EditorDragIntentValue | null
): EditorDropAction {
  if (!intent) {
    return none("missing-intent");
  }
  const target = intent.target;
  if (!target) {
    return none("missing-target");
  }
  if (!target.valid) {
    return none("invalid-target");
  }

  if (intent.kind === "external-file") {
    if (target.kind === "asset-browser-root") {
      return {
        kind: "import-assets",
        effect: "copy",
        ...(target.label ? { label: target.label } : {}),
      };
    }
    if (
      target.kind === "asset-ref" ||
      target.kind === "texture-slot" ||
      target.kind === "viewport"
    ) {
      return {
        kind: "import-external-file",
        targetKind: target.kind,
        ...(target.entity !== undefined ? { targetEntity: target.entity } : {}),
        effect: target.effect ?? intent.effect ?? "copy",
        ...(target.label ? { label: target.label } : {}),
      };
    }
    return none("unsupported-target");
  }

  if (intent.kind === "entity") {
    const entities = draggedEntities(intent);
    if (entities.length === 0) {
      return none("missing-source");
    }
    if (target.kind === "hierarchy-root") {
      return {
        kind: "reparent-entity",
        entities,
        effect: "move",
        ...(target.label ? { label: target.label } : {}),
      };
    }
    if (target.kind === "hierarchy-entity" && target.entity !== undefined) {
      if (target.position === "before" || target.position === "after") {
        return {
          kind: "reorder-entity",
          entities,
          targetEntity: target.entity,
          position: target.position,
          effect: "move",
          ...(target.label ? { label: target.label } : {}),
        };
      }
      return {
        kind: "reparent-entity",
        entities,
        parent: target.entity,
        effect: "move",
        ...(target.label ? { label: target.label } : {}),
      };
    }
    return none("unsupported-target");
  }

  const asset = droppedAssetSource(intent);
  if (!asset) {
    return none("missing-source");
  }

  if (target.kind === "asset-browser-folder") {
    if (!asset.path) {
      return none("missing-source");
    }
    const targetFolderPath = target.path ?? "";
    return {
      kind: "move-asset",
      sourcePath: asset.path,
      targetFolderPath,
      targetPath: assetPathInFolder(asset.path, targetFolderPath),
      effect: "move",
      ...(target.label ? { label: target.label } : {}),
    };
  }

  if (target.kind === "asset-ref") {
    return {
      kind: "assign-asset-ref",
      asset,
      effect: "assign",
      ...(target.label ? { label: target.label } : {}),
    };
  }

  if (target.kind === "material-slot") {
    return {
      kind: "assign-material-slot",
      asset,
      effect: "assign",
      ...(target.label ? { label: target.label } : {}),
    };
  }

  if (target.kind === "texture-slot") {
    return {
      kind: "assign-texture-slot",
      asset,
      effect: "assign",
      ...(target.label ? { label: target.label } : {}),
    };
  }

  if (target.kind === "viewport") {
    if (target.effect === "assign" && target.entity !== undefined) {
      return {
        kind: "assign-asset-to-entity",
        asset,
        entity: target.entity,
        target: "viewport",
        effect: "assign",
        ...(target.label ? { label: target.label } : {}),
      };
    }
    return {
      kind: "create-entity-from-asset",
      asset,
      ...(target.entity !== undefined ? { parent: target.entity } : {}),
      target: "viewport",
      effect: "create",
      ...(target.label ? { label: target.label } : {}),
    };
  }

  if (target.kind === "hierarchy-root") {
    return {
      kind: "create-entity-from-asset",
      asset,
      target: "hierarchy",
      effect: "create",
      ...(target.label ? { label: target.label } : {}),
    };
  }

  if (target.kind === "hierarchy-entity" && target.entity !== undefined) {
    if (target.effect === "assign") {
      return {
        kind: "assign-asset-to-entity",
        asset,
        entity: target.entity,
        target: "hierarchy",
        effect: "assign",
        ...(target.label ? { label: target.label } : {}),
      };
    }
    return {
      kind: "create-entity-from-asset",
      asset,
      parent: target.entity,
      target: "hierarchy",
      effect: "create",
      ...(target.label ? { label: target.label } : {}),
    };
  }

  return none("unsupported-target");
}
