import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWorld } from "@fnayr/ecs";
import { EditorStore } from "./store";
import { testRegistry, testResources } from "./test-registry.test-utils";
import {
  EDITOR_ASSET_BROWSER,
  EDITOR_HOVERED,
  EDITOR_DRAG_INTENT,
  EDITOR_INSPECTOR_FOCUS,
  EDITOR_INSPECTOR_PANELS,
  EDITOR_INSPECTION_TARGET,
  EDITOR_SELECTED,
  EDITOR_SELECTION,
  EDITOR_TOOL_STATE,
} from "./editor-state";

function stubLocalStorage() {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      values.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      values.delete(key);
    }),
  });
}

describe("EditorStore scene dirty state", () => {
  beforeEach(() => {
    stubLocalStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("marks the scene dirty for authored component changes and destruction", () => {
    const world = createWorld(testRegistry);
    const store = new EditorStore(world);

    expect(store.isSceneDirty()).toBe(false);

    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Cube" });
    expect(store.isSceneDirty()).toBe(true);

    store.markClean();
    world.destroyEntity(entity);
    expect(store.isSceneDirty()).toBe(true);

    store.dispose();
  });

  it("does not mark dirty for selection or runtime resources", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const store = new EditorStore(world);
    const entity = world.createEntity();

    store.selectEntity(entity);
    expect(store.isSceneDirty()).toBe(false);
    expect(world.hasComponent(entity, EDITOR_SELECTED)).toBe(true);
    expect(world.getResource(EDITOR_SELECTION)).toEqual({
      primary: entity,
      order: [entity],
    });

    world.setResource("LoadingState", {
      pending: 1,
      ready: 0,
      failed: 0,
      total: 1,
      blockGameplay: false,
    });
    expect(store.isSceneDirty()).toBe(false);

    store.dispose();
  });

  it("stores selection membership as ECS tags and keeps primary order in a resource", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const store = new EditorStore(world);
    const first = world.createEntity();
    const second = world.createEntity();
    const third = world.createEntity();
    world.setComponent(first, "Meta", { name: "First" });
    world.setComponent(third, "EditorSelectable", {
      enabled: false,
      priority: 0,
    });

    store.selectEntities([first, third, second, first]);
    expect(world.hasComponent(first, EDITOR_SELECTED)).toBe(true);
    expect(world.hasComponent(second, EDITOR_SELECTED)).toBe(true);
    expect(world.hasComponent(third, EDITOR_SELECTED)).toBe(false);
    expect(world.getResource(EDITOR_SELECTION)).toEqual({
      primary: second,
      order: [first, second],
    });

    world.setComponent(third, "EditorSelectable", {
      enabled: true,
      priority: 0,
    });
    store.addEntityToSelection(third);
    expect(world.getResource(EDITOR_SELECTION)).toEqual({
      primary: third,
      order: [first, second, third],
    });

    store.inspectEntityComponent(first, "Meta");
    expect(world.getResource(EDITOR_SELECTION)).toEqual({
      primary: first,
      order: [first],
    });
    expect(world.getResource(EDITOR_INSPECTOR_FOCUS)).toEqual({
      entity: first,
      componentType: "Meta",
    });

    store.selectEntity(null);
    expect(world.hasComponent(first, EDITOR_SELECTED)).toBe(false);
    expect(world.hasComponent(second, EDITOR_SELECTED)).toBe(false);
    expect(world.hasComponent(third, EDITOR_SELECTED)).toBe(false);
    expect(world.getResource(EDITOR_SELECTION)).toEqual({ order: [] });

    store.dispose();
  });

  it("stores hover membership as one session ECS tag without dirtying the scene", () => {
    const world = createWorld(testRegistry);
    const store = new EditorStore(world);
    const first = world.createEntity();
    const second = world.createEntity();
    const disabled = world.createEntity();
    world.setComponent(disabled, "EditorSelectable", {
      enabled: false,
      priority: 0,
    });
    store.markClean();

    const listener = vi.fn();
    const unsubscribe = store.subscribeHover(listener);

    store.setHoveredEntity(first);
    expect(store.getHoveredEntity()).toBe(first);
    expect(store.isEntityHovered(first)).toBe(true);
    expect(world.hasComponent(first, EDITOR_HOVERED)).toBe(true);
    expect(store.isSceneDirty()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    store.setHoveredEntity(second);
    expect(store.getHoveredEntity()).toBe(second);
    expect(world.hasComponent(first, EDITOR_HOVERED)).toBe(false);
    expect(world.hasComponent(second, EDITOR_HOVERED)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(2);

    store.setHoveredEntity(disabled);
    expect(store.getHoveredEntity()).toBeNull();
    expect(world.hasComponent(second, EDITOR_HOVERED)).toBe(false);
    expect(world.hasComponent(disabled, EDITOR_HOVERED)).toBe(false);
    expect(listener).toHaveBeenCalledTimes(3);

    unsubscribe();
    store.dispose();
  });

  it("clears hovered entity when it is destroyed", () => {
    const world = createWorld(testRegistry);
    const store = new EditorStore(world);
    const entity = world.createEntity();
    const listener = vi.fn();
    const unsubscribe = store.subscribeHover(listener);

    store.setHoveredEntity(entity);
    world.destroyEntity(entity);

    expect(store.getHoveredEntity()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    store.dispose();
  });

  it("inspects entity components without storing component focus in selection", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const store = new EditorStore(world);
    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Box" });
    store.markClean();

    const selectionListener = vi.fn();
    const focusListener = vi.fn();
    const inspectionListener = vi.fn();
    const unsubscribeSelection = store.subscribeSelection(selectionListener);
    const unsubscribeFocus = store.subscribeInspectorFocus(focusListener);
    const unsubscribeInspection =
      store.subscribeInspectionTarget(inspectionListener);
    store.inspectEntityComponent(entity, "Meta");

    expect(store.getSelectedEntity()).toBe(entity);
    expect(store.getSelectedComponentType()).toBe("Meta");
    expect(store.getInspectorFocusedComponent()).toEqual({
      entity,
      componentType: "Meta",
    });
    expect(world.getResource(EDITOR_SELECTION)).toEqual({
      primary: entity,
      order: [entity],
    });
    expect(world.getResource(EDITOR_INSPECTOR_FOCUS)).toEqual({
      entity,
      componentType: "Meta",
    });
    expect(world.getResource(EDITOR_INSPECTION_TARGET)).toEqual({
      kind: "entity",
      entity,
    });
    expect(store.isSceneDirty()).toBe(false);
    expect(selectionListener).toHaveBeenCalledTimes(1);
    expect(focusListener).toHaveBeenCalledTimes(1);
    expect(inspectionListener).toHaveBeenCalledTimes(1);

    store.clearSelectedComponentType();
    expect(store.getSelectedComponentType()).toBeNull();
    expect(world.getResource(EDITOR_SELECTION)).toEqual({
      primary: entity,
      order: [entity],
    });
    expect(world.getResource(EDITOR_INSPECTOR_FOCUS)).toEqual({});
    expect(store.isSceneDirty()).toBe(false);
    expect(selectionListener).toHaveBeenCalledTimes(1);
    expect(focusListener).toHaveBeenCalledTimes(2);

    store.inspectAsset({
      kind: "folder",
      path: "textures",
      name: "textures",
      fileCount: 2,
      itemCount: 3,
    });
    expect(store.getInspectedAsset()?.kind).toBe("folder");
    expect(inspectionListener).toHaveBeenCalledTimes(2);

    store.inspectEntityComponent(entity, "Meta");
    expect(store.getInspectionTarget()).toEqual({ kind: "entity", entity });
    expect(store.getInspectorFocusedComponent()).toEqual({
      entity,
      componentType: "Meta",
    });
    expect(selectionListener).toHaveBeenCalledTimes(1);
    expect(focusListener).toHaveBeenCalledTimes(3);
    expect(inspectionListener).toHaveBeenCalledTimes(3);

    unsubscribeInspection();
    unsubscribeFocus();
    unsubscribeSelection();
    store.dispose();
  });

  it("tracks inspector focus as a session resource", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const store = new EditorStore(world);
    const entity = world.createEntity();
    const other = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Box" });
    world.setComponent(other, "Meta", { name: "Ground" });
    store.markClean();

    const listener = vi.fn();
    const unsubscribe = store.subscribeInspectorFocus(listener);

    store.inspectEntityComponent(entity, "Meta");
    expect(store.getInspectorFocusedComponent()).toEqual({
      entity,
      componentType: "Meta",
    });
    expect(world.getResource(EDITOR_INSPECTOR_FOCUS)).toEqual({
      entity,
      componentType: "Meta",
    });
    expect(store.isSceneDirty()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    store.selectEntity(other);
    expect(store.getInspectorFocusedComponent()).toBeNull();
    expect(world.getResource(EDITOR_INSPECTOR_FOCUS)).toEqual({});
    expect(listener).toHaveBeenCalledTimes(2);

    store.focusInspectorComponent(other, "Meta");
    expect(store.getInspectorFocusedComponent()).toEqual({
      entity: other,
      componentType: "Meta",
    });
    world.removeComponent(other, "Meta");
    expect(store.getInspectorFocusedComponent()).toBeNull();
    expect(world.getResource(EDITOR_INSPECTOR_FOCUS)).toEqual({});
    expect(store.isSceneDirty()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(4);

    unsubscribe();
    store.dispose();
  });

  it("tracks inspector panel expansion as a session resource", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const store = new EditorStore(world);
    store.markClean();

    const listener = vi.fn();
    const unsubscribe = store.subscribeInspectorPanels(listener);

    expect(store.getInspectorPanelState()).toEqual({
      expandedComponentTypes: ["Transform3D"],
    });
    expect(store.isInspectorComponentExpanded("Transform3D")).toBe(true);
    expect(store.isInspectorComponentExpanded("Meta")).toBe(false);

    store.setInspectorComponentExpanded("Meta", true);
    expect(store.isInspectorComponentExpanded("Meta")).toBe(true);
    expect(world.getResource(EDITOR_INSPECTOR_PANELS)).toEqual({
      expandedComponentTypes: ["Transform3D", "Meta"],
    });
    expect(store.isSceneDirty()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    store.setInspectorComponentExpanded("Transform3D", false);
    expect(store.isInspectorComponentExpanded("Transform3D")).toBe(false);
    expect(world.getResource(EDITOR_INSPECTOR_PANELS)).toEqual({
      expandedComponentTypes: ["Meta"],
    });
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    store.dispose();
  });

  it("tracks the active inspection target as session state", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const store = new EditorStore(world);
    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Box" });
    store.markClean();

    const listener = vi.fn();
    const unsubscribe = store.subscribeInspectionTarget(listener);

    store.inspectAsset({
      kind: "file",
      path: "textures/checker.png",
      name: "checker.png",
      assetType: "texture",
      stableUri: "asset:textures-checker",
      catalogId: "catalog-1",
      catalogLabel: "Checker",
    });
    expect(store.getInspectedAsset()).toEqual({
      kind: "file",
      path: "textures/checker.png",
      name: "checker.png",
      assetType: "texture",
      stableUri: "asset:textures-checker",
      catalogId: "catalog-1",
      catalogLabel: "Checker",
    });
    expect(world.getResource(EDITOR_INSPECTION_TARGET)).toEqual({
      kind: "file",
      path: "textures/checker.png",
      name: "checker.png",
      assetType: "texture",
      stableUri: "asset:textures-checker",
      catalogId: "catalog-1",
      catalogLabel: "Checker",
    });
    expect(store.isSceneDirty()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    store.selectEntity(entity);
    expect(store.getInspectionTarget()).toEqual({ kind: "entity", entity });
    expect(store.getInspectedAsset()).toBeNull();
    expect(world.getResource(EDITOR_INSPECTION_TARGET)).toEqual({
      kind: "entity",
      entity,
    });
    expect(world.getResource(EDITOR_SELECTION)).toEqual({
      primary: entity,
      order: [entity],
    });
    expect(store.isSceneDirty()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);

    store.inspectAsset({
      kind: "folder",
      path: "textures",
      name: "textures",
      fileCount: 2,
      itemCount: 3,
    });
    store.selectEntity(entity);
    expect(store.getInspectionTarget()).toEqual({ kind: "entity", entity });
    expect(listener).toHaveBeenCalledTimes(4);

    store.inspectAsset({
      kind: "folder",
      path: "textures",
      name: "textures",
      fileCount: 2,
      itemCount: 3,
    });
    store.clearAssetInspection();
    expect(store.getInspectionTarget()).toEqual({ kind: "entity", entity });
    expect(listener).toHaveBeenCalledTimes(6);

    store.clearInspectionTarget();
    expect(store.getInspectionTarget()).toBeNull();
    expect(world.getResource(EDITOR_INSPECTION_TARGET)).toEqual({});
    expect(listener).toHaveBeenCalledTimes(7);

    store.inspectEntity(entity);
    world.destroyEntity(entity);
    expect(store.getInspectionTarget()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(9);

    unsubscribe();
    store.dispose();
  });

  it("tracks drag intent as session state without dirtying the scene", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const store = new EditorStore(world);
    const entity = world.createEntity();
    const target = world.createEntity();
    store.markClean();

    const listener = vi.fn();
    const unsubscribe = store.subscribeDragIntent(listener);

    store.beginDragIntent({
      kind: "entity",
      source: "hierarchy",
      entity,
      entities: [entity],
      label: "Box",
      effect: "move",
    });
    expect(store.getDragIntent()).toEqual({
      kind: "entity",
      source: "hierarchy",
      entity,
      entities: [entity],
      label: "Box",
      effect: "move",
    });
    expect(world.getResource(EDITOR_DRAG_INTENT)).toEqual({
      kind: "entity",
      source: "hierarchy",
      entity,
      entities: [entity],
      label: "Box",
      effect: "move",
    });
    expect(store.isSceneDirty()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    store.setDragIntentTarget({
      kind: "hierarchy-entity",
      entity: target,
      position: "inside",
      effect: "move",
      label: "Move inside Ground",
      valid: true,
    });
    expect(store.getDragIntent()?.target).toEqual({
      kind: "hierarchy-entity",
      entity: target,
      position: "inside",
      effect: "move",
      label: "Move inside Ground",
      valid: true,
    });
    expect(store.isSceneDirty()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);

    store.clearDragIntentTarget();
    expect(store.getDragIntent()).toEqual({
      kind: "entity",
      source: "hierarchy",
      entity,
      entities: [entity],
      label: "Box",
      effect: "move",
    });
    expect(listener).toHaveBeenCalledTimes(3);

    store.clearDragIntent();
    expect(store.getDragIntent()).toBeNull();
    expect(world.getResource(EDITOR_DRAG_INTENT)).toEqual({});
    expect(store.isSceneDirty()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(4);

    unsubscribe();
    store.dispose();
  });

  it("tracks transform tool state as a session resource without dirtying the scene", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const store = new EditorStore(world);
    store.markClean();

    const listener = vi.fn();
    const unsubscribe = store.subscribeToolState(listener);

    expect(store.getToolState()).toEqual({
      mode: "translate",
      space: "world",
      snap: { translate: null, rotate: null, scale: null },
    });

    store.setTransformMode("rotate");
    store.setTransformSpace("local");
    store.setTransformSnap("translate", 0.5);
    store.setTransformSnap("rotate", 15);
    store.setTransformSnap("scale", 0.25);

    expect(store.getToolState()).toEqual({
      mode: "rotate",
      space: "local",
      snap: { translate: 0.5, rotate: 15, scale: 0.25 },
    });
    expect(world.getResource(EDITOR_TOOL_STATE)).toEqual({
      mode: "rotate",
      space: "local",
      snap: { translate: 0.5, rotate: 15, scale: 0.25 },
    });
    expect(store.isSceneDirty()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(5);

    store.setTransformSnap("scale", null);
    expect(store.getToolState().snap.scale).toBeNull();
    expect(world.getResource(EDITOR_TOOL_STATE)).toEqual({
      mode: "rotate",
      space: "local",
      snap: { translate: 0.5, rotate: 15 },
    });
    expect(listener).toHaveBeenCalledTimes(6);

    store.toggleTransformSpace();
    expect(store.getToolState().space).toBe("world");
    expect(listener).toHaveBeenCalledTimes(7);

    unsubscribe();
    store.dispose();
  });

  it("tracks asset browser navigation as a session resource without dirtying the scene", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const store = new EditorStore(world);
    store.markClean();

    const listener = vi.fn();
    const unsubscribe = store.subscribeAssetBrowser(listener);

    expect(store.getAssetBrowserState()).toEqual({
      currentFolderPath: "",
    });

    store.setAssetBrowserCurrentFolderPath("models/characters");
    expect(store.getAssetBrowserCurrentFolderPath()).toBe("models/characters");
    expect(store.getAssetBrowserState()).toEqual({
      currentFolderPath: "models/characters",
    });
    expect(world.getResource(EDITOR_ASSET_BROWSER)).toEqual({
      currentFolderPath: "models/characters",
    });
    expect(store.isSceneDirty()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    store.setAssetBrowserCurrentFolderPath("");
    expect(store.getAssetBrowserCurrentFolderPath()).toBe("");
    expect(world.getResource(EDITOR_ASSET_BROWSER)).toEqual({});
    expect(store.isSceneDirty()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    store.dispose();
  });

  it("reacts to editor resources changed directly on the world", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const store = new EditorStore(world);
    const first = world.createEntity();
    const second = world.createEntity();
    world.setComponent(first, "Meta", { name: "First" });
    world.setComponent(second, "Meta", { name: "Second" });
    world.setComponent(first, EDITOR_SELECTED);
    world.setComponent(second, EDITOR_SELECTED);
    store.markClean();

    const selectionListener = vi.fn();
    const focusListener = vi.fn();
    const panelListener = vi.fn();
    const inspectionListener = vi.fn();
    const dragListener = vi.fn();
    const toolListener = vi.fn();
    const assetBrowserListener = vi.fn();

    const unsubscribeSelection = store.subscribeSelection(selectionListener);
    const unsubscribeFocus = store.subscribeInspectorFocus(focusListener);
    const unsubscribePanels = store.subscribeInspectorPanels(panelListener);
    const unsubscribeInspection =
      store.subscribeInspectionTarget(inspectionListener);
    const unsubscribeDrag = store.subscribeDragIntent(dragListener);
    const unsubscribeTool = store.subscribeToolState(toolListener);
    const unsubscribeAssetBrowser =
      store.subscribeAssetBrowser(assetBrowserListener);

    world.setResource(EDITOR_SELECTION, {
      primary: first,
      order: [second, first],
    });
    expect(store.getSelectedEntities()).toEqual([second, first]);
    expect(store.getSelectedEntity()).toBe(first);
    expect(selectionListener).toHaveBeenCalledTimes(1);

    world.setResource(EDITOR_INSPECTOR_FOCUS, {
      entity: first,
      componentType: "Meta",
    });
    expect(store.getInspectorFocusedComponent()).toEqual({
      entity: first,
      componentType: "Meta",
    });
    expect(focusListener).toHaveBeenCalledTimes(1);

    world.setResource(EDITOR_INSPECTOR_PANELS, {
      expandedComponentTypes: ["Meta"],
    });
    expect(store.getInspectorPanelState()).toEqual({
      expandedComponentTypes: ["Meta"],
    });
    expect(panelListener).toHaveBeenCalledTimes(1);

    world.setResource(EDITOR_INSPECTION_TARGET, {
      kind: "file",
      path: "textures/checker.png",
      name: "checker.png",
      stableUri: "asset:textures-checker",
    });
    expect(store.getInspectionTarget()).toEqual({
      kind: "file",
      path: "textures/checker.png",
      name: "checker.png",
      assetType: null,
      stableUri: "asset:textures-checker",
    });
    expect(inspectionListener).toHaveBeenCalledTimes(2);

    world.setResource(EDITOR_DRAG_INTENT, {
      kind: "asset",
      source: "asset-browser",
      path: "models/robot.glb",
      label: "Robot",
    });
    expect(store.getDragIntent()).toEqual({
      kind: "asset",
      source: "asset-browser",
      path: "models/robot.glb",
      assetType: null,
      label: "Robot",
    });
    expect(dragListener).toHaveBeenCalledTimes(1);

    world.setResource(EDITOR_TOOL_STATE, {
      mode: "scale",
      space: "local",
      snap: { scale: 0.25 },
    });
    expect(store.getToolState()).toEqual({
      mode: "scale",
      space: "local",
      snap: { translate: null, rotate: null, scale: 0.25 },
    });
    expect(toolListener).toHaveBeenCalledTimes(1);

    world.setResource(EDITOR_ASSET_BROWSER, {
      currentFolderPath: "models",
    });
    expect(store.getAssetBrowserCurrentFolderPath()).toBe("models");
    expect(assetBrowserListener).toHaveBeenCalledTimes(1);
    expect(store.isSceneDirty()).toBe(false);

    unsubscribeAssetBrowser();
    unsubscribeTool();
    unsubscribeDrag();
    unsubscribeInspection();
    unsubscribePanels();
    unsubscribeFocus();
    unsubscribeSelection();
    store.dispose();
  });

  it("does not double-notify subscribers for store-owned resource writes", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const store = new EditorStore(world);
    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Box" });
    store.markClean();

    const selectionListener = vi.fn();
    const focusListener = vi.fn();
    const panelListener = vi.fn();
    const inspectionListener = vi.fn();
    const dragListener = vi.fn();
    const toolListener = vi.fn();
    const assetBrowserListener = vi.fn();

    const unsubscribeSelection = store.subscribeSelection(selectionListener);
    const unsubscribeFocus = store.subscribeInspectorFocus(focusListener);
    const unsubscribePanels = store.subscribeInspectorPanels(panelListener);
    const unsubscribeInspection =
      store.subscribeInspectionTarget(inspectionListener);
    const unsubscribeDrag = store.subscribeDragIntent(dragListener);
    const unsubscribeTool = store.subscribeToolState(toolListener);
    const unsubscribeAssetBrowser =
      store.subscribeAssetBrowser(assetBrowserListener);

    store.selectEntity(entity);
    expect(selectionListener).toHaveBeenCalledTimes(1);
    expect(inspectionListener).toHaveBeenCalledTimes(1);

    store.focusInspectorComponent(entity, "Meta");
    expect(focusListener).toHaveBeenCalledTimes(1);
    expect(selectionListener).toHaveBeenCalledTimes(1);
    expect(inspectionListener).toHaveBeenCalledTimes(1);

    store.setInspectorComponentExpanded("Meta", true);
    expect(panelListener).toHaveBeenCalledTimes(1);

    store.inspectAsset({
      kind: "folder",
      path: "materials",
      name: "materials",
      fileCount: 1,
      itemCount: 1,
    });
    expect(inspectionListener).toHaveBeenCalledTimes(2);

    store.beginDragIntent({
      kind: "asset",
      source: "asset-browser",
      path: "models/robot.glb",
      label: "Robot",
    });
    expect(dragListener).toHaveBeenCalledTimes(1);

    store.setTransformMode("rotate");
    expect(toolListener).toHaveBeenCalledTimes(1);

    store.setAssetBrowserCurrentFolderPath("models");
    expect(assetBrowserListener).toHaveBeenCalledTimes(1);
    expect(store.isSceneDirty()).toBe(false);

    unsubscribeAssetBrowser();
    unsubscribeTool();
    unsubscribeDrag();
    unsubscribeInspection();
    unsubscribePanels();
    unsubscribeFocus();
    unsubscribeSelection();
    store.dispose();
  });

  it("stops observing world resource changes when disposed", () => {
    const world = createWorld(testRegistry, {
      resources: testResources,
    });
    const store = new EditorStore(world);
    const listener = vi.fn();

    store.subscribeToolState(listener);
    store.dispose();

    world.setResource(EDITOR_TOOL_STATE, {
      mode: "rotate",
      space: "world",
      snap: {},
    });

    expect(listener).not.toHaveBeenCalled();
  });

  it("tracks multi-selection with a primary entity", () => {
    const world = createWorld(testRegistry);
    const store = new EditorStore(world);
    const first = world.createEntity();
    const second = world.createEntity();
    const third = world.createEntity();
    const listener = vi.fn();
    const unsubscribe = store.subscribeSelection(listener);

    store.selectEntities([first, second, first]);
    expect(store.getSelectedEntities()).toEqual([first, second]);
    expect(store.getSelectedEntity()).toBe(second);
    expect(store.isEntitySelected(first)).toBe(true);

    store.addEntityToSelection(third);
    expect(store.getSelectedEntities()).toEqual([first, second, third]);
    expect(store.getSelectedEntity()).toBe(third);

    store.toggleEntitySelection(second);
    expect(store.getSelectedEntities()).toEqual([first, third]);
    expect(store.getSelectedEntity()).toBe(third);

    world.destroyEntity(third);
    expect(store.getSelectedEntities()).toEqual([first]);
    expect(store.getSelectedEntity()).toBe(first);
    expect(store.isSceneDirty()).toBe(true);
    expect(listener).toHaveBeenCalled();

    unsubscribe();
    store.dispose();
  });

  it("suppresses load/setup mutations and clears dirty when scene metadata is set", () => {
    const world = createWorld(testRegistry);
    const store = new EditorStore(world);

    store.runWithoutDirty(() => {
      const entity = world.createEntity();
      world.setComponent(entity, "Meta", { name: "Loaded" });
    });
    expect(store.isSceneDirty()).toBe(false);

    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Edited" });
    expect(store.isSceneDirty()).toBe(true);

    store.setScene("scene-1", "Saved Scene");
    expect(store.getSceneId()).toBe("scene-1");
    expect(store.getSceneName()).toBe("Saved Scene");
    expect(store.getLastSceneId()).toBe("scene-1");
    expect(store.isSceneDirty()).toBe(false);

    store.clearLastSceneId();
    expect(store.getLastSceneId()).toBeNull();
    expect(store.getSceneId()).toBe("scene-1");
    expect(store.getSceneName()).toBe("Saved Scene");

    store.dispose();
  });

  it("renames scene metadata without changing dirty state or last scene id", () => {
    const world = createWorld(testRegistry);
    const store = new EditorStore(world);

    store.setScene("scene-1", "Saved Scene");
    const entity = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Edited" });
    expect(store.isSceneDirty()).toBe(true);

    store.setSceneName("Renamed Scene");

    expect(store.getSceneId()).toBe("scene-1");
    expect(store.getSceneName()).toBe("Renamed Scene");
    expect(store.getLastSceneId()).toBe("scene-1");
    expect(store.isSceneDirty()).toBe(true);

    store.dispose();
  });
});
