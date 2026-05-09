import { useRef, useEffect, useCallback, useState } from "react";
import type {
  MaterialAssetRefData,
  StandardMaterialData,
} from "@fnayr/three-engine";
import type { EditorSession } from "./setup";
import {
  pickEntity,
  viewportPointOnGroundPlane,
} from "@fnayr/editor-three";
import {
  FNAYR_ASSET_MIME,
  droppedAssetEntityName,
  inferAssetType,
  parseDraggedAssetPayload,
  getEditorMaterialGraph,
  upsertImportedFileAsset,
  type DraggedAssetPayload,
} from "@fnayr/editor-assets";
import {
  createEntityCommand,
  type EntityCommandInput,
} from "@fnayr/editor-core";
import type { editorRegistry } from "./editorRegistry";
import { createMaterialAssetFile } from "@fnayr/editor-assets";
import {
  cleanupEditorGeneratedMaterialAsset,
  editorGeneratedMaterialMeta,
  restoreEditorGeneratedMaterialAsset,
  type EditorGeneratedMaterialAssetSnapshot,
} from "@fnayr/editor-assets";
import {
  createEntityTemplateCommand,
  createModelAssetEntityTemplate,
  modelAssetTemplateInputFromDraggedAsset,
  useAssetInspector,
} from "@fnayr/editor-react";

type Props = {
  session: EditorSession;
};

export function Viewport({ session }: Props) {
  const { closeAssetInspector } = useAssetInspector();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(
    session.renderer.domElement
  );
  const [dragOver, setDragOver] = useState(false);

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
    };

    // Track pointer start position for click-to-select
    let pointerDownPos: { x: number; y: number } | null = null;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 0) {
        pointerDownPos = { x: e.clientX, y: e.clientY };
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      // Click-to-select on left button release, if pointer hasn't moved much
      if (e.button === 0 && pointerDownPos && !gizmoActive) {
        const dx = e.clientX - pointerDownPos.x;
        const dy = e.clientY - pointerDownPos.y;
        if (dx * dx + dy * dy < 25) {
          const entity = pickEntity(e, canvas, session.camera, session.binding);
          if (entity !== null && (e.metaKey || e.ctrlKey || e.shiftKey)) {
            session.store.toggleEntitySelection(entity);
          } else {
            session.store.selectEntity(entity);
          }
          closeAssetInspector();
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
          gizmo.setMode("translate");
          break;
        case "e":
          gizmo.setMode("rotate");
          break;
        case "r":
          gizmo.setMode("scale");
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
    canvas.addEventListener("pointerup", onPointerUp);
    window.addEventListener("keydown", onKeyDown);

    return () => {
      ro.disconnect();
      gizmo.onDraggingChanged = null;
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("keydown", onKeyDown);
      if (container.contains(canvas)) {
        container.removeChild(canvas);
      }
    };
  }, [closeAssetInspector, session, resize]);

  const handleViewportDragOver = (e: React.DragEvent) => {
    if (
      e.dataTransfer.types.includes(FNAYR_ASSET_MIME) ||
      e.dataTransfer.types.includes("Files")
    ) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setDragOver(true);
    }
  };

  const handleViewportDragLeave = () => setDragOver(false);

  const handleViewportDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const dropPosition = viewportPointOnGroundPlane({
      camera: session.camera,
      bounds: canvasRef.current.getBoundingClientRect(),
      clientX: e.clientX,
      clientY: e.clientY,
    });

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
    const modelInput = assetPayload
      ? modelAssetTemplateInputFromDraggedAsset(assetPayload)
      : null;

    if (modelInput) {
      const material = getEditorMaterialGraph(
        session.assetManifestStore,
        "default",
        session.projectFolder.isOpen
      );
      const command = createEntityTemplateCommand(
        world,
        session.hierarchy,
        createModelAssetEntityTemplate(modelInput),
        {
          material,
          registry: world.registry,
          transform: { position: dropPosition },
        },
        {
          label: `Drop ${modelInput.name ?? "Model"}`,
        }
      );
      if (!command) {
        return;
      }
      commandStack.execute({
        label: command.label,
        execute: () => {
          command.execute();
          const entity = command.getEntity();
          if (entity !== null) {
            store.selectEntity(entity);
          }
        },
        undo: command.undo,
      });
      closeAssetInspector();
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
      const textureMaterial: StandardMaterialData = {
        kind: "standard",
        color: [1, 1, 1, 1],
        roughness: 0.5,
        metalness: 0,
        baseColorTexture: {
          kind: "asset",
          type: "texture",
          uri,
          sub: "",
          options: {},
        },
      };
      let material: StandardMaterialData | MaterialAssetRefData =
        textureMaterial;

      if (session.projectFolder.isOpen) {
        try {
          const result = await createMaterialAssetFile(
            session.projectFolder,
            session.assetManifestStore,
            {
              name: `${name} Material`,
              material: textureMaterial,
              meta: editorGeneratedMaterialMeta("texture-drop", {
                cleanupOnUnused: true,
              }),
            }
          );
          material = {
            kind: "material",
            type: "material",
            uri: result.stableUri,
          };
          const entry = session.assetManifestStore.getEntryByUri(result.path);
          if (entry) {
            generatedMaterialSnapshot = {
              path: result.path,
              stableUri: result.stableUri,
              text: result.text,
              entry,
            };
          }
        } catch (err) {
          console.warn("Failed to create texture material asset:", err);
        }
      }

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
    closeAssetInspector();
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
      {dragOver && (
        <div className="absolute inset-2 border-2 border-accent/50 border-dashed rounded-lg pointer-events-none z-10 flex items-center justify-center">
          <div className="bg-panel/90 backdrop-blur-sm px-4 py-2 rounded-md border border-accent/30">
            <span className="text-accent text-xs font-medium">Drop asset here</span>
          </div>
        </div>
      )}
    </div>
  );
}
