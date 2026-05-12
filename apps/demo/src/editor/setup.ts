import * as THREE from "three";
import {
  CommandBuffer,
  createWorld,
  Hierarchy,
  type EcsWorld,
  type World,
} from "@fnayr/ecs";
import {
  editorRegistry,
  editorResources,
  type EditorResources,
} from "./editorRegistry";
import {
  createBackgroundSyncSystem,
  createCameraSyncSystem,
  createLightSyncSystem,
  createMaterialAssetDependencySystem,
  createMaterialHandler,
  createMeshAssetHandler,
  createModelHandler,
  createModelMaterialOverrideDependencySystem,
  createModelMaterialOverrideHandler,
  createModelMaterialOverrideTextureHandler,
  createRenderSurface,
  createRenderSyncSystem,
  createTransformSyncSystem,
  createTextureHandler,
  GltfAssetLoader,
  isMaterialAsset,
  MaterialAssetLoader,
  MeshAssetLoader,
  normalizeRendererSettings,
  RenderRuntime as ThreeBinding,
  TextureAssetLoader,
  type MaterialResolver,
  type RenderSurface,
  type RenderSurfaceRenderer,
  type TextureResolver,
} from "@fnayr/three-engine";
import { AssetManager } from "@fnayr/assets";
import {
  createEditorVisibilitySyncSystem,
  EDITOR_LAYER,
  HoverBounds,
} from "@fnayr/editor-three";
import {
  EditorSceneController,
  EditorStore,
} from "@fnayr/editor-core";
import { GizmoManager } from "@fnayr/editor-three";
import { SelectionBounds } from "@fnayr/editor-three";
import { EditorCameraControls } from "@fnayr/editor-three";
import { EditorCommandStack } from "@fnayr/editor-core";
import {
  AssetDiagnosticsStore,
  AssetManifestStore,
  AssetResolver,
  AssetUriResolver,
  createAssetResolveSystem,
  createEditorAssetRequestSystem,
  ensureEditorMaterialAssets,
  editorMaterialAssetSpecs,
  getEditorMaterialGraphs,
  normalizeProjectSceneAssetReferencesForSave,
  ThumbnailCache,
  type ProjectFolder,
  type SlotEntry,
} from "@fnayr/editor-assets";
import { FileSystemProjectStorage } from "@fnayr/editor-project";
import { ProjectLifecycleController } from "./projectLifecycle";

type Registry = typeof editorRegistry;

function createEditorViewportCamera(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(3, 3, 5);
  camera.lookAt(0, 0.5, 0);
  camera.layers.enable(EDITOR_LAYER);
  return camera;
}

function lookAtRotation(
  position: [number, number, number],
  target: [number, number, number]
): [number, number, number, number] {
  const camera = new THREE.PerspectiveCamera();
  camera.position.fromArray(position);
  camera.lookAt(...target);
  return [
    camera.quaternion.x,
    camera.quaternion.y,
    camera.quaternion.z,
    camera.quaternion.w,
  ];
}

function cloneSceneData(data: unknown): unknown {
  if (typeof structuredClone === "function") {
    return structuredClone(data);
  }
  return JSON.parse(JSON.stringify(data)) as unknown;
}

export type EditorSession = {
  world: EcsWorld<Registry>;
  binding: ThreeBinding<Registry>;
  hierarchy: Hierarchy<Registry>;
  store: EditorStore<Registry>;
  gizmo: GizmoManager<Registry>;
  controls: EditorCameraControls;
  renderer: RenderSurfaceRenderer & { domElement: HTMLCanvasElement };
  camera: THREE.PerspectiveCamera;
  surface: RenderSurface<Registry>;
  projectFolder: ProjectFolder;
  resolver: AssetUriResolver;
  thumbnailCache: ThumbnailCache;
  assetManifestStore: AssetManifestStore;
  projectReady: Promise<void>;
  sceneController: EditorSceneController<Registry>;
  assetDiagnostics: AssetDiagnosticsStore;
  commandStack: EditorCommandStack<Registry>;
  selectionBounds: SelectionBounds<Registry>;
  hoverBounds: HoverBounds<Registry>;
  reloadAsset: (type: string, uris: string[]) => void;
  projectLifecycle: ProjectLifecycleController;
  dispose: () => void;
};

export async function createEditorSession(canvas: HTMLCanvasElement): Promise<EditorSession> {
  const world = createWorld(editorRegistry, { resources: editorResources });
  const binding = new ThreeBinding(world);
  const hierarchy = new Hierarchy(world);
  const store = new EditorStore(world);
  const commandStack = new EditorCommandStack(store);
  const commands = new CommandBuffer(world);
  const cameraSync = createCameraSyncSystem(binding);

  const rendererSettings = normalizeRendererSettings({
    backend: "webgl",
    antialias: true,
    pixelRatio: { mode: "device" },
  });
  world.setResource("RendererSettings", rendererSettings);

  const surface = await createRenderSurface(binding, {
    canvas,
    settings: rendererSettings,
  });
  const renderer = surface.renderer as RenderSurfaceRenderer & {
    domElement: HTMLCanvasElement;
  };
  const camera = createEditorViewportCamera();

  // Project folder + URI resolver + thumbnail cache
  const projectFolder = new FileSystemProjectStorage();
  const resolver = new AssetUriResolver(projectFolder);
  const thumbnailCache = new ThumbnailCache(projectFolder);

  // Asset pipeline
  const assetManager = new AssetManager();
  assetManager.registerLoader("glb", new GltfAssetLoader());
  assetManager.registerLoader("mesh", new MeshAssetLoader());
  assetManager.registerLoader("material", new MaterialAssetLoader());
  assetManager.registerLoader("texture", new TextureAssetLoader());
  const materialResolver: MaterialResolver = {
    get(uri, _sub) {
      const entry = assetManager.peek(AssetManager.cacheKey("material", uri));
      return entry?.status === "ready" && isMaterialAsset(entry.asset)
        ? entry.asset.material
        : undefined;
    },
  };
  const textureResolver: TextureResolver = (ref) => {
    const entry = assetManager.peek(AssetManager.cacheKey(ref.type, ref.uri));
    const asset = entry?.asset as { texture?: unknown } | undefined;
    return entry?.status === "ready" && asset?.texture instanceof THREE.Texture
      ? asset.texture
      : undefined;
  };
  const assetManifestStore = new AssetManifestStore(
    projectFolder,
    assetManager,
    resolver
  );
  const projectConnectionReady = projectFolder
    .restore({ requestPermission: false })
    .catch((error) => {
      console.warn("Failed to restore project folder:", error);
      return false;
    });
  const projectReady = projectConnectionReady
    .then(async (connected) => {
      if (!connected) {
        return;
      }
      await assetManifestStore.load();
    })
    .catch((error) => {
      console.warn("Failed to load project assets:", error);
    });
  const projectConnected = await projectConnectionReady;
  await projectReady;
  const editorMaterials = getEditorMaterialGraphs(
    assetManifestStore,
    projectConnected,
    { allowMissingCatalogRef: true }
  );
  let newSceneTemplateData: unknown = { version: 1, entities: [] };
  const sceneController = new EditorSceneController({
    registry: editorRegistry,
    world,
    hierarchy,
    store,
    projectFolder,
    assetManifestStore,
    sceneStore: projectFolder.scenes,
    projectReady,
    commandStack,
    prepareSceneDataForSave: (data) => {
      const result = normalizeProjectSceneAssetReferencesForSave(
        data,
        assetManifestStore
      );
      if (result.issues.length > 0) {
        throw new Error(result.issues[0]!.message);
      }
      return result.data;
    },
    createNewSceneData: () => cloneSceneData(newSceneTemplateData),
  });
  const slots: Map<string, SlotEntry> = new Map();

  function reloadAsset(type: string, uris: string[]): void {
    const uriSet = new Set(uris.filter(Boolean));
    if (uriSet.size === 0) {
      return;
    }

    const keys = new Set(
      Array.from(uriSet, (entry) => AssetManager.cacheKey(type, entry))
    );
    const reloads = new Map<
      string,
      { type: string; uri: string; options?: Record<string, unknown> }
    >();
    const pendingSlotsByKey = new Map<string, SlotEntry[]>();

    for (const slot of slots.values()) {
      if (slot.type !== type) {
        continue;
      }
      const slotKey =
        slot.key || AssetManager.cacheKey(slot.type, slot.uri);
      if (!keys.has(slotKey)) {
        continue;
      }
      reloads.set(slotKey, {
        type: slot.type,
        uri: slot.uri,
        options: slot.options,
      });
      const pendingSlots = pendingSlotsByKey.get(slotKey) ?? [];
      pendingSlots.push(slot);
      pendingSlotsByKey.set(slotKey, pendingSlots);
    }

    for (const uri of uriSet) {
      const key = AssetManager.cacheKey(type, uri);
      if (!reloads.has(key) && assetManager.peek(key)) {
        reloads.set(key, { type, uri });
      }
    }

    for (const [key, reload] of reloads) {
      const matchingSlots = pendingSlotsByKey.get(key) ?? [];
      if (assetManager.peek(key)) {
        assetManager.reload(reload.type, reload.uri, reload.options);
      } else {
        for (const _slot of matchingSlots) {
          assetManager.request(reload.type, reload.uri, reload.options);
        }
      }

      for (const slot of matchingSlots) {
        slot.key = key;
        slot.status = "pending";
        slot.clearOnPending = false;
        slot.removeOnClear = false;
        slot.version++;
      }
    }
  }

  async function prepareEditorMaterialsForSession(): Promise<void> {
    const materials = await ensureEditorMaterialAssets(
      projectFolder,
      assetManifestStore
    );
    const materialUris = Object.values(materials)
      .map((material) => (material.kind === "material" ? material.uri : ""))
      .filter(Boolean);
    reloadAsset("material", [
      ...Object.values(editorMaterialAssetSpecs).map((spec) => spec.path),
      ...materialUris,
    ]);
  }

  const projectLifecycle = new ProjectLifecycleController({
    projectFolder,
    loadAssetManifest: async () => {
      await assetManifestStore.load();
    },
    prepareEditorMaterials: prepareEditorMaterialsForSession,
    openLastScene: () => sceneController.openLastScene(),
  });

  void projectReady
    .then(() =>
      projectLifecycle.prepareOpenProject({ openLastScene: true })
    )
    .catch((error) => {
      console.warn("Failed to prepare restored project:", error);
    });

  const gizmo = new GizmoManager(
    world,
    binding,
    store,
    commandStack,
    camera,
    canvas
  );
  const selectionBounds = new SelectionBounds(binding, store, world);
  const hoverBounds = new HoverBounds(binding, store, world);
  const controls = new EditorCameraControls(camera, canvas);
  controls.attach();

  const renderSync = createRenderSyncSystem(binding);
  const assetRequestSync = createEditorAssetRequestSystem<Registry>(
    assetManager,
    slots,
    editorRegistry,
    {
      onLoadingStats(statsWorld, stats) {
        (statsWorld as World<Registry, EditorResources>).setResource(
          "LoadingState",
          {
            ...stats,
            blockGameplay: stats.pending > 0,
          }
        );
      },
    }
  );
  const assetDiagnostics = new AssetDiagnosticsStore({
    slots,
    assetManager,
    assetManifestStore,
    retryFailed: assetRequestSync.retryFailed,
  });
  const materialAssetDependencySync = createMaterialAssetDependencySystem(
    assetManager,
    slots
  );
  const modelMaterialOverrideDependencySync =
    createModelMaterialOverrideDependencySystem(assetManager, slots);
  const assetResolver = new AssetResolver<Registry, ThreeBinding<Registry>>();
  assetResolver.register(
    createModelHandler({ materialResolver, textureResolver }) as any
  );
  assetResolver.register(
    createModelMaterialOverrideHandler({
      materialResolver,
      textureResolver,
    }) as any
  );
  assetResolver.register(createModelMaterialOverrideTextureHandler() as any);
  assetResolver.register(createMeshAssetHandler() as any);
  assetResolver.register(createMaterialHandler() as any);
  assetResolver.register(createTextureHandler() as any);
  const assetResolveSync = createAssetResolveSystem(assetManager, binding as any, slots, assetResolver as any);
  const lightSync = createLightSyncSystem(binding.scene, binding, {
    helperLayer: EDITOR_LAYER,
  });
  const backgroundSync = createBackgroundSyncSystem<Registry>(binding.scene);
  const transformSync = createTransformSyncSystem(binding, {
    shouldSkipTransform: (entity) =>
      gizmo.dragging && entity === gizmo.attachedEntity,
    hierarchy,
  });
  const editorVisibilitySync = createEditorVisibilitySyncSystem(binding, {
    hierarchy,
  });

  // Bootstrap frame — spawn initial entities
  world.beginFrame();

  const mainCameraPosition: [number, number, number] = [0, 1.6, 5];
  const mainCamera = world.createEntity();
  world.setComponent(mainCamera, "Meta", { name: "Main Camera" });
  world.setComponent(mainCamera, "Transform3D", {
    position: mainCameraPosition,
    rotation: lookAtRotation(mainCameraPosition, [0, 1, 0]),
    scale: [1, 1, 1],
  });
  world.setComponent(mainCamera, "PerspectiveCamera", {
    fov: 60,
    near: 0.1,
    far: 100,
    zoom: 1,
  });
  world.setComponent(mainCamera, "ActiveCamera");

  const box = world.createEntity();
  world.setComponent(box, "Meta", { name: "Box" });
  world.setComponent(box, "Transform3D", {
    position: [0, 1, 0],
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
  });
  world.setComponent(box, "MeshRenderer", {
    geometry: { kind: "box", width: 1, height: 1, depth: 1 },
    material: editorMaterials.box,
    castShadow: false,
    receiveShadow: false,
  });

  const ground = world.createEntity();
  world.setComponent(ground, "Meta", { name: "Ground" });
  world.setComponent(ground, "Transform3D", {
    position: [0, 0, 0],
    rotation: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2],
    scale: [10, 10, 1],
  });
  world.setComponent(ground, "MeshRenderer", {
    geometry: { kind: "plane", width: 1, height: 1 },
    material: editorMaterials.ground,
    castShadow: false,
    receiveShadow: false,
  });

  // Lights as ECS entities
  const ambientEntity = world.createEntity();
  world.setComponent(ambientEntity, "Meta", { name: "Ambient Light" });
  world.setComponent(ambientEntity, "AmbientLight", {
    color: [0.25, 0.25, 0.25, 1],
    intensity: 2,
  });

  const dirLightEntity = world.createEntity();
  world.setComponent(dirLightEntity, "Meta", { name: "Directional Light" });
  world.setComponent(dirLightEntity, "Transform3D", {
    position: [5, 10, 7],
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
  });
  world.setComponent(dirLightEntity, "DirectionalLight", {
    color: [1, 1, 1, 1],
    intensity: 1.5,
  });

  const bgEntity = world.createEntity();
  world.setComponent(bgEntity, "Meta", { name: "Background" });
  world.setComponent(bgEntity, "Background", {
    color: [0.53, 0.81, 0.92],
    intensity: 1,
    blurriness: 0,
  });

  // Run sync systems to build initial scene graph
  renderSync(world, 0, commands);
  cameraSync(world, 0, commands);
  assetRequestSync(world as any, 0, commands as any);
  materialAssetDependencySync(world as any, 0, commands as any);
  modelMaterialOverrideDependencySync(world as any, 0, commands as any);
  assetResolveSync(world as any, 0, commands as any);
  assetDiagnostics.tick();
  lightSync(world, 0, commands);
  backgroundSync(world, 0, commands);
  transformSync(world, 0, commands);
  editorVisibilitySync(world, 0, commands);
  commands.flush();
  world.endFrame();
  store.markClean();
  commandStack.markClean();
  newSceneTemplateData = sceneController.serializeScene();

  // RAF loop — no scheduler, just render sync + render
  let rafId = 0;
  let prevTime = performance.now();

  function loop() {
    const now = performance.now();
    const dt = (now - prevTime) / 1000;
    prevTime = now;

    world.beginFrame();
    controls.update(dt);
    renderSync(world, 0, commands);
    cameraSync(world, 0, commands);
    assetRequestSync(world as any, 0, commands as any);
    materialAssetDependencySync(world as any, 0, commands as any);
    modelMaterialOverrideDependencySync(world as any, 0, commands as any);
    assetResolveSync(world as any, 0, commands as any);
    assetDiagnostics.tick();
    lightSync(world, 0, commands);
    backgroundSync(world, 0, commands);
    transformSync(world, 0, commands);
    editorVisibilitySync(world, 0, commands);
    commands.flush();
    gizmo.tick();
    selectionBounds.tick();
    hoverBounds.tick();
    world.endFrame();
    surface.render(camera);
    rafId = requestAnimationFrame(loop);
  }
  rafId = requestAnimationFrame(loop);

  function dispose() {
    cancelAnimationFrame(rafId);
    controls.dispose();
    hoverBounds.dispose();
    selectionBounds.dispose();
    gizmo.dispose();
    sceneController.dispose();
    assetDiagnostics.dispose();
    commandStack.dispose();
    store.dispose();
    assetManifestStore.dispose();
    projectLifecycle.dispose();
    resolver.dispose();
    assetManager.dispose();
    binding.dispose();
    surface.dispose();
  }

  // Expose for devtools inspection
  (window as any).__editor = {
    world,
    binding,
    hierarchy,
    store,
    gizmo,
    controls,
    renderer,
    camera,
    surface,
    assetManager,
    slots,
    projectFolder,
    resolver,
    thumbnailCache,
    assetManifestStore,
    projectReady,
    sceneController,
    assetDiagnostics,
    commandStack,
    selectionBounds,
    hoverBounds,
    reloadAsset,
    projectLifecycle,
  };

  return {
    world,
    binding,
    hierarchy,
    store,
    gizmo,
    controls,
    renderer,
    camera,
    surface,
    projectFolder,
    resolver,
    thumbnailCache,
    assetManifestStore,
    projectReady,
    sceneController,
    assetDiagnostics,
    commandStack,
    selectionBounds,
    hoverBounds,
    reloadAsset,
    projectLifecycle,
    dispose,
  };
}
