import { useRef, useEffect, useCallback } from "react";
import type { MaterialGraphData } from "@fnayr/three-engine";
import type { EditorSession } from "./setup";
import {
  pickEntity,
  viewportPointOnGroundPlane,
} from "@fnayr/editor-three";
import {
  draggedAssetPayloadType,
  droppedAssetEntityName,
  inferAssetType,
  getEditorMaterialGraph,
  upsertImportedFileAsset,
  type DraggedAssetPayload,
} from "@fnayr/editor-assets";
import {
  createEntityCommand,
  isEditorPickTarget,
  type EditorDragIntentValue,
  type EntityCommandInput,
} from "@fnayr/editor-core";
import type { editorRegistry } from "./editorRegistry";
import {
  cleanupEditorGeneratedMaterialAsset,
  restoreEditorGeneratedMaterialAsset,
  type EditorGeneratedMaterialAssetSnapshot,
} from "@fnayr/editor-assets";
import {
  assetDropPayloadFromEditorSource,
  createAssetDropCommand,
  createTextureDropMaterialGraph,
  editorDragIntentFromDataTransfer,
  resolveAssetDropPreview,
  resolveAssetDropOperation,
  resolveEditorDropAction,
  type AssetDropPreview,
  type AssetDropTarget,
  useEditorDragIntent,
} from "@fnayr/editor-react";

type Props = {
  session: EditorSession;
};

type ViewportDropPreview =
  | AssetDropPreview
  | {
      kind: "create-texture-plane" | "drop-file";
      effect: "create";
      label: string;
    };

export function Viewport({ session }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(
    session.renderer.domElement
  );
  const dragIntent = useEditorDragIntent();
  const viewportDropTarget =
    dragIntent?.target?.kind === "viewport" && dragIntent.target.valid
      ? dragIntent.target
      : null;

  const resize = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    session.surface.resize(w, h, {
      camera: session.camera,
      updateStyle: false,
    });
    session.surface.render(session.camera);
  }, [session]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const canvas = canvasRef.current;
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    container.appendChild(canvas);
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const { gizmo, controls } = session;
    let gizmoActive = false;

    gizmo.onDraggingChanged = (dragging: boolean) => {
      gizmoActive = dragging;
      controls.enabled = !dragging;
      if (dragging) {
        session.store.setHoveredEntity(null);
      }
    };

    // Track pointer start position for click-to-select
    let pointerDownPos: { x: number; y: number } | null = null;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 0) {
        pointerDownPos = { x: e.clientX, y: e.clientY };
        session.store.setHoveredEntity(null);
      }
    };

    const pickEditorTarget = (e: PointerEvent): number | null => {
      const pickedEntity = pickEntity(
        e,
        canvas,
        session.camera,
        session.binding
      );
      return pickedEntity !== null &&
        isEditorPickTarget(session.world, pickedEntity)
        ? pickedEntity
        : null;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (gizmoActive || e.buttons !== 0) {
        session.store.setHoveredEntity(null);
        return;
      }
      session.store.setHoveredEntity(pickEditorTarget(e));
    };

    const clearHover = () => {
      session.store.setHoveredEntity(null);
    };

    const onPointerUp = (e: PointerEvent) => {
      // Click-to-select on left button release, if pointer hasn't moved much
      if (e.button === 0 && pointerDownPos && !gizmoActive) {
        const dx = e.clientX - pointerDownPos.x;
        const dy = e.clientY - pointerDownPos.y;
        if (dx * dx + dy * dy < 25) {
          const targetEntity = pickEditorTarget(e);
          if (
            targetEntity !== null &&
            (e.metaKey || e.ctrlKey || e.shiftKey)
          ) {
            session.store.toggleEntitySelection(targetEntity);
          } else {
            session.store.selectEntity(targetEntity);
          }
        }
      }
      pointerDownPos = null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }
      switch (e.key.toLowerCase()) {
        case "w":
          session.store.setTransformMode("translate");
          break;
        case "e":
          session.store.setTransformMode("rotate");
          break;
        case "r":
          session.store.setTransformMode("scale");
          break;
        case "f": {
          const sel = session.store.getSelectedEntity();
          if (sel != null) {
            const obj = session.binding.get(sel);
            if (obj) session.controls.focusOnObject(obj);
          }
          break;
        }
      }
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointerleave", clearHover);
    window.addEventListener("keydown", onKeyDown);

    return () => {
      ro.disconnect();
      gizmo.onDraggingChanged = null;
      session.store.setHoveredEntity(null);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointerleave", clearHover);
      window.removeEventListener("keydown", onKeyDown);
      if (container.contains(canvas)) {
        container.removeChild(canvas);
      }
    };
  }, [session, resize]);

  function viewportTargetEntityFromEvent(e: React.DragEvent): number | null {
    const pickedEntity = pickEntity(
      { clientX: e.clientX, clientY: e.clientY } as PointerEvent,
      canvasRef.current,
      session.camera,
      session.binding
    );
    return pickedEntity !== null &&
      isEditorPickTarget(session.world, pickedEntity)
      ? pickedEntity
      : null;
  }

  function assetDropPayloadFromIntent(
    intent: EditorDragIntentValue | null
  ): DraggedAssetPayload | null {
    if (intent?.kind !== "asset") {
      return null;
    }
    const payload = assetDropPayloadFromEditorSource({
      path: intent.path,
      uri: intent.uri,
      assetType: intent.assetType,
      sub: intent.sub,
      label: intent.label,
    });
    return payload.path || payload.uri || payload.type ? payload : null;
  }

  function getViewportDropPreview(
    intent: EditorDragIntentValue | null,
    targetEntity: number | null
  ): ViewportDropPreview | null {
    if (intent?.kind === "external-file") {
      return { kind: "drop-file", effect: "create", label: "Drop file" };
    }

    const payload = assetDropPayloadFromIntent(intent);
    if (!payload) return null;

    const operationPreview = resolveAssetDropPreview(
      session.world,
      payload,
      targetEntity !== null
        ? { kind: "entity", entity: targetEntity }
        : { kind: "root" }
    );
    if (operationPreview) {
      return operationPreview;
    }

    const type = draggedAssetPayloadType(payload);
    if (type === "texture") {
      return {
        kind: "create-texture-plane",
        effect: "create",
        label: "Create texture plane",
      };
    }

    return null;
  }

  function viewportTargetForDrag(
    intent: EditorDragIntentValue,
    targetEntity: number | null,
    preview: ViewportDropPreview
  ) {
    const includeEntity =
      targetEntity !== null &&
      (intent.kind === "external-file" || preview.effect === "assign");
    return {
      kind: "viewport" as const,
      ...(includeEntity ? { entity: targetEntity } : {}),
      effect: preview.effect,
      label: preview.label,
      valid: true,
    };
  }

  function clearViewportDragIntent() {
    if (session.store.getDragIntent()?.kind === "external-file") {
      session.store.clearDragIntent();
      return;
    }
    session.store.clearDragIntentTarget();
  }

  const handleViewportDragOver = (e: React.DragEvent) => {
    const targetEntity = viewportTargetEntityFromEvent(e);
    const draftTarget = {
      kind: "viewport" as const,
      ...(targetEntity !== null ? { entity: targetEntity } : {}),
      effect: "create" as const,
      label: "Drop asset",
      valid: true,
    };
    const intent = editorDragIntentFromDataTransfer(
      e.dataTransfer,
      draftTarget
    );
    const preview = getViewportDropPreview(intent, targetEntity);
    if (!intent || !preview) {
      clearViewportDragIntent();
      return;
    }

    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    session.store.beginDragIntent({
      ...intent,
      label: intent.kind === "external-file" ? preview.label : intent.label,
      effect: preview.effect,
      target: viewportTargetForDrag(intent, targetEntity, preview),
    });
  };

  const handleViewportDragLeave = () => {
    clearViewportDragIntent();
  };

  async function externalFileAssetPayload(
    file: File
  ): Promise<DraggedAssetPayload> {
    const type = inferAssetType(file.name);
    let name = "Imported Asset";
    let uri: string | null = null;
    let payload: DraggedAssetPayload = {
      path: file.name,
      type,
      label: droppedAssetEntityName({ path: file.name }),
    };

    if (session.projectFolder.isOpen) {
      try {
        const relativePath = await session.projectFolder.importFile(file);
        uri = relativePath;
        name = droppedAssetEntityName({ path: relativePath });
        payload = { path: relativePath, uri, type, label: name };
        const entry = await upsertImportedFileAsset(
          session.assetManifestStore,
          relativePath,
          file,
          type
        );
        if (entry) {
          await session.assetManifestStore.save();
          uri = session.assetManifestStore.stableUriForEntry(entry);
          payload = { path: relativePath, uri, type, label: name };
        }
      } catch (err) {
        console.warn("Failed to import dropped file:", err);
      }
    }

    if (!uri) {
      uri = URL.createObjectURL(file);
      payload = { path: file.name, uri, type, label: payload.label };
    }

    return payload;
  }

  function viewportAssetDropTarget(
    entity: number | undefined,
    dropPosition: [number, number, number],
    options: { createChild?: boolean } = {}
  ): AssetDropTarget {
    return entity !== undefined
      ? {
          kind: "entity",
          entity,
          ...(options.createChild ? { fallbackParent: entity } : {}),
          transform: { position: dropPosition },
        }
      : {
          kind: "root",
          transform: { position: dropPosition },
        };
  }

  async function executeViewportAssetDrop(
    assetPayload: DraggedAssetPayload,
    target: AssetDropTarget
  ): Promise<boolean> {
    const { world, store, commandStack } = session;
    const operation = resolveAssetDropOperation(world, assetPayload, target);

    if (operation) {
      const material = getEditorMaterialGraph(
        session.assetManifestStore,
        "default",
        session.projectFolder.isOpen
      );
      let textureMaterial: MaterialGraphData | undefined;
      let generatedMaterialSnapshot:
        | EditorGeneratedMaterialAssetSnapshot
        | null = null;
      if (operation.kind === "assign-texture-material") {
        const prepared = await createTextureDropMaterialGraph({
          projectFolder: session.projectFolder,
          assetManifestStore: session.assetManifestStore,
          texture: operation.texture,
          name: operation.name,
        });
        textureMaterial = prepared.material;
        generatedMaterialSnapshot = prepared.generatedMaterialSnapshot;
      }
      const command = createAssetDropCommand(
        world,
        session.hierarchy,
        operation,
        {
          material,
          registry: world.registry,
          assetManifestStore: session.assetManifestStore,
          textureMaterial,
        }
      );
      if (!command) {
        if (generatedMaterialSnapshot) {
          void cleanupEditorGeneratedMaterialAsset({
            world,
            projectFolder: session.projectFolder,
            assetManifestStore: session.assetManifestStore,
            thumbnailCache: session.thumbnailCache,
            snapshot: generatedMaterialSnapshot,
          });
        }
        return false;
      }
      let hasExecuted = false;
      return commandStack.execute({
        label: command.label,
        execute: () => {
          if (hasExecuted && generatedMaterialSnapshot) {
            void restoreEditorGeneratedMaterialAsset({
              projectFolder: session.projectFolder,
              assetManifestStore: session.assetManifestStore,
              snapshot: generatedMaterialSnapshot,
            });
          }
          hasExecuted = true;
          command.execute();
          const entity = command.getEntity();
          if (entity !== null) {
            store.selectEntity(entity);
          }
        },
        undo: () => {
          command.undo();
          if (generatedMaterialSnapshot) {
            void cleanupEditorGeneratedMaterialAsset({
              world,
              projectFolder: session.projectFolder,
              assetManifestStore: session.assetManifestStore,
              thumbnailCache: session.thumbnailCache,
              snapshot: generatedMaterialSnapshot,
            });
          }
        },
      });
    }

    const uri = assetPayload.uri ?? assetPayload.path ?? null;
    if (!uri) return false;

    const type = draggedAssetPayloadType(assetPayload);
    const name = droppedAssetEntityName(assetPayload);
    const position =
      target.transform?.position ?? ([0, 0, 0] as [number, number, number]);
    const components: EntityCommandInput<typeof editorRegistry>["components"] = {
      Meta: { name },
      Transform3D: {
        position,
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    };
    let generatedMaterialSnapshot:
      | EditorGeneratedMaterialAssetSnapshot
      | null = null;

    if (type === "texture") {
      const prepared = await createTextureDropMaterialGraph({
        projectFolder: session.projectFolder,
        assetManifestStore: session.assetManifestStore,
        texture: {
          kind: "asset",
          type: "texture",
          uri,
          sub: "",
          options: {},
        },
        name,
      });
      const material = prepared.material;
      generatedMaterialSnapshot = prepared.generatedMaterialSnapshot;

      components.MeshRenderer = {
        geometry: { kind: "plane", width: 2, height: 2 },
        material,
        castShadow: false,
        receiveShadow: false,
      };
    }

    const command = createEntityCommand(world, {
      label: `Drop ${name}`,
      components,
    });
    let hasExecuted = false;
    return commandStack.execute({
      label: command.label,
      execute: () => {
        if (hasExecuted && generatedMaterialSnapshot) {
          void restoreEditorGeneratedMaterialAsset({
            projectFolder: session.projectFolder,
            assetManifestStore: session.assetManifestStore,
            snapshot: generatedMaterialSnapshot,
          });
        }
        hasExecuted = true;
        command.execute();
        const entity = command.getEntity();
        if (entity !== null) {
          store.selectEntity(entity);
        }
      },
      undo: () => {
        command.undo();
        if (generatedMaterialSnapshot) {
          void cleanupEditorGeneratedMaterialAsset({
            world,
            projectFolder: session.projectFolder,
            assetManifestStore: session.assetManifestStore,
            thumbnailCache: session.thumbnailCache,
            snapshot: generatedMaterialSnapshot,
          });
        }
      },
    });
  }

  const handleViewportDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const action = resolveEditorDropAction(session.store.getDragIntent());
    session.store.clearDragIntent();
    const dropPosition = viewportPointOnGroundPlane({
      camera: session.camera,
      bounds: canvasRef.current.getBoundingClientRect(),
      clientX: e.clientX,
      clientY: e.clientY,
    });

    if (
      action.kind === "create-entity-from-asset" &&
      action.target === "viewport"
    ) {
      await executeViewportAssetDrop(
        assetDropPayloadFromEditorSource(action.asset),
        viewportAssetDropTarget(action.parent, dropPosition, {
          createChild: action.parent !== undefined,
        })
      );
      return;
    }

    if (
      action.kind === "assign-asset-to-entity" &&
      action.target === "viewport"
    ) {
      await executeViewportAssetDrop(
        assetDropPayloadFromEditorSource(action.asset),
        viewportAssetDropTarget(action.entity, dropPosition)
      );
      return;
    }

    if (
      action.kind === "import-external-file" &&
      action.targetKind === "viewport"
    ) {
      const file = e.dataTransfer.files?.[0];
      if (!file) return;
      await executeViewportAssetDrop(
        await externalFileAssetPayload(file),
        viewportAssetDropTarget(action.targetEntity, dropPosition)
      );
    }
  };

  return (
    <div
      data-testid="viewport"
      ref={containerRef}
      className="flex-1 min-w-0 min-h-0 relative bg-editor-bg"
      onDragOver={handleViewportDragOver}
      onDragLeave={handleViewportDragLeave}
      onDrop={handleViewportDrop}
    >
      {viewportDropTarget && (
        <div
          className={`absolute inset-2 border-2 border-dashed rounded-lg pointer-events-none z-10 flex items-center justify-center ${
            viewportDropTarget.effect === "assign"
              ? "border-accent/70 bg-accent/5"
              : "border-accent/45"
          }`}
        >
          <div className="bg-panel/90 backdrop-blur-sm px-4 py-2 rounded-md border border-accent/30">
            <span className="text-accent text-xs font-medium">
              {viewportDropTarget.label ?? "Drop asset"}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
