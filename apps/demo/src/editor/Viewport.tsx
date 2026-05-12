import { useRef, useEffect, useCallback, useState } from "react";
import type { MaterialGraphData } from "@fnayr/three-engine";
import type { EditorSession } from "./setup";
import {
  pickEntity,
  viewportPointOnGroundPlane,
} from "@fnayr/editor-three";
import {
  FNAYR_ASSET_MIME,
  draggedAssetPayloadFromDataTransfer,
  draggedAssetPayloadType,
  droppedAssetEntityName,
  inferAssetType,
  parseDraggedAssetPayload,
  getEditorMaterialGraph,
  upsertImportedFileAsset,
  type DraggedAssetPayload,
} from "@fnayr/editor-assets";
import {
  createEntityCommand,
  isEditorPickTarget,
  type EntityCommandInput,
} from "@fnayr/editor-core";
import type { editorRegistry } from "./editorRegistry";
import {
  cleanupEditorGeneratedMaterialAsset,
  restoreEditorGeneratedMaterialAsset,
  type EditorGeneratedMaterialAssetSnapshot,
} from "@fnayr/editor-assets";
import {
  createAssetDropCommand,
  createTextureDropMaterialGraph,
  resolveAssetDropPreview,
  resolveAssetDropOperation,
  type AssetDropPreview,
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
  const [dropPreview, setDropPreview] =
    useState<ViewportDropPreview | null>(null);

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

  function assetDropPayloadFromEvent(
    e: React.DragEvent
  ): { path?: string; uri?: string; type?: string | null } | null {
    return draggedAssetPayloadFromDataTransfer(e.dataTransfer);
  }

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

  function getViewportDropPreview(e: React.DragEvent): ViewportDropPreview | null {
    const payload = assetDropPayloadFromEvent(e);
    if (!payload) {
      return e.dataTransfer.types.includes("Files")
        ? { kind: "drop-file", effect: "create", label: "Drop file" }
        : null;
    }

    const targetEntity = viewportTargetEntityFromEvent(e);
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

  function clearViewportDragIntent() {
    if (session.store.getDragIntent()?.kind === "external-file") {
      session.store.clearDragIntent();
      return;
    }
    session.store.clearDragIntentTarget();
  }

  const handleViewportDragOver = (e: React.DragEvent) => {
    const preview = getViewportDropPreview(e);
    if (!preview) {
      setDropPreview(null);
      clearViewportDragIntent();
      return;
    }

    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    const targetEntity = viewportTargetEntityFromEvent(e);
    const target = {
      kind: "viewport" as const,
      ...(targetEntity !== null ? { entity: targetEntity } : {}),
      effect: preview.effect,
      label: preview.label,
      valid: true,
    };
    if (e.dataTransfer.types.includes("Files")) {
      session.store.beginDragIntent({
        kind: "external-file",
        source: "os",
        label: preview.label,
        effect: preview.effect,
        target,
      });
    } else {
      session.store.setDragIntentTarget(target);
    }
    setDropPreview((current) =>
      current?.kind === preview.kind &&
      current.effect === preview.effect &&
      current.label === preview.label
        ? current
        : preview
    );
  };

  const handleViewportDragLeave = () => {
    setDropPreview(null);
    clearViewportDragIntent();
  };

  const handleViewportDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDropPreview(null);
    session.store.clearDragIntent();
    const dropPosition = viewportPointOnGroundPlane({
      camera: session.camera,
      bounds: canvasRef.current.getBoundingClientRect(),
      clientX: e.clientX,
      clientY: e.clientY,
    });
    const pickedEntity = pickEntity(
      { clientX: e.clientX, clientY: e.clientY } as PointerEvent,
      canvasRef.current,
      session.camera,
      session.binding
    );

    let uri: string | null = null;
    let type: string | null = null;
    let name = "Imported Asset";
    let assetPayload: DraggedAssetPayload | null = null;

    // Internal asset browser drop
    const assetData = e.dataTransfer.getData(FNAYR_ASSET_MIME);
    if (assetData) {
      const parsed = parseDraggedAssetPayload(assetData);
      if (parsed) {
        assetPayload = parsed;
        uri = parsed.uri ?? parsed.path ?? null;
        type = parsed.type ?? null;
        name = droppedAssetEntityName(parsed);
      }
    }

    // External file drop from OS
    if (!uri) {
      const file = e.dataTransfer.files?.[0];
      if (!file) return;
      type = inferAssetType(file.name);
      name = droppedAssetEntityName({ path: file.name });

      if (session.projectFolder.isOpen) {
        try {
          const relativePath = await session.projectFolder.importFile(file);
          uri = relativePath;
          name = droppedAssetEntityName({ path: relativePath });
          assetPayload = { path: relativePath, uri, type, label: name };
          const entry = await upsertImportedFileAsset(
            session.assetManifestStore,
            relativePath,
            file,
            type
          );
          if (entry) {
            await session.assetManifestStore.save();
            uri = session.assetManifestStore.stableUriForEntry(entry);
            assetPayload = { path: relativePath, uri, type, label: name };
          }
        } catch (err) {
          console.warn("Failed to import dropped file:", err);
        }
      }
      if (!uri) {
        uri = URL.createObjectURL(file);
        assetPayload = { path: file.name, uri, type, label: name };
      }
    }

    if (!uri) return;

    const { world, store, commandStack } = session;
    const operation = assetPayload
      ? resolveAssetDropOperation(
          world,
          assetPayload,
          pickedEntity !== null && isEditorPickTarget(world, pickedEntity)
            ? {
                kind: "entity",
                entity: pickedEntity,
                transform: { position: dropPosition },
              }
            : {
                kind: "root",
                transform: { position: dropPosition },
              }
        )
      : null;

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
        return;
      }
      let hasExecuted = false;
      commandStack.execute({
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
      return;
    }

    const components: EntityCommandInput<typeof editorRegistry>["components"] = {
      Meta: { name },
      Transform3D: {
        position: dropPosition,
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
    commandStack.execute({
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
      {dropPreview && (
        <div
          className={`absolute inset-2 border-2 border-dashed rounded-lg pointer-events-none z-10 flex items-center justify-center ${
            dropPreview.effect === "assign"
              ? "border-accent/70 bg-accent/5"
              : "border-accent/45"
          }`}
        >
          <div className="bg-panel/90 backdrop-blur-sm px-4 py-2 rounded-md border border-accent/30">
            <span className="text-accent text-xs font-medium">
              {dropPreview.label}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
