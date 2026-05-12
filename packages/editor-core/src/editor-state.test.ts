import { describe, expect, it } from "vitest";
import { createWorld } from "@fnayr/ecs";
import { testRegistry, testResources } from "./test-registry.test-utils";
import {
  EDITOR_HOVERED,
  EDITOR_ASSET_BROWSER,
  EDITOR_HIDDEN,
  EDITOR_DRAG_INTENT,
  EDITOR_INSPECTOR_FOCUS,
  EDITOR_INSPECTOR_PANELS,
  EDITOR_INSPECTION_TARGET,
  EDITOR_LOCKED,
  EDITOR_SELECTABLE,
  EDITOR_TOOL_STATE,
  getEditorAssetBrowserState,
  getEditorInspectedAsset,
  getEditorDragIntent,
  getEditorHoveredEntity,
  getEditorInspectionTarget,
  getEditorInspectorFocus,
  getEditorInspectorPanelState,
  getEditorToolState,
  isEditorEditable,
  isEditorHovered,
  isEditorHidden,
  isEditorInspectable,
  isEditorLocked,
  isEditorPickTarget,
  isEditorSelectable,
  isEditorTransformTarget,
  setEditorInspectionTarget,
  setEditorAssetBrowserState,
  setEditorDragIntent,
  setEditorInspectorFocusState,
  setEditorInspectorPanelState,
  setEditorToolState,
} from "./editor-state";

describe("editor state semantics", () => {
  it("derives selectable, inspectable, editable, pickable, and transform target policy", () => {
    const world = createWorld(testRegistry);
    const normal = world.createEntity();
    const locked = world.createEntity();
    const hidden = world.createEntity();
    const unselectable = world.createEntity();
    const lockedHidden = world.createEntity();

    world.setComponent(locked, EDITOR_LOCKED);
    world.setComponent(hidden, EDITOR_HIDDEN);
    world.setComponent(unselectable, EDITOR_SELECTABLE, {
      enabled: false,
      priority: 0,
    });
    world.setComponent(lockedHidden, EDITOR_LOCKED);
    world.setComponent(lockedHidden, EDITOR_HIDDEN);

    expect(isEditorSelectable(world, normal)).toBe(true);
    expect(isEditorInspectable(world, normal)).toBe(true);
    expect(isEditorEditable(world, normal)).toBe(true);
    expect(isEditorPickTarget(world, normal)).toBe(true);
    expect(isEditorTransformTarget(world, normal)).toBe(true);

    expect(isEditorLocked(world, locked)).toBe(true);
    expect(isEditorInspectable(world, locked)).toBe(true);
    expect(isEditorEditable(world, locked)).toBe(false);
    expect(isEditorPickTarget(world, locked)).toBe(false);
    expect(isEditorTransformTarget(world, locked)).toBe(false);

    expect(isEditorHidden(world, hidden)).toBe(true);
    expect(isEditorInspectable(world, hidden)).toBe(true);
    expect(isEditorEditable(world, hidden)).toBe(true);
    expect(isEditorPickTarget(world, hidden)).toBe(false);
    expect(isEditorTransformTarget(world, hidden)).toBe(false);

    expect(isEditorSelectable(world, unselectable)).toBe(false);
    expect(isEditorInspectable(world, unselectable)).toBe(false);
    expect(isEditorEditable(world, unselectable)).toBe(false);
    expect(isEditorPickTarget(world, unselectable)).toBe(false);
    expect(isEditorTransformTarget(world, unselectable)).toBe(false);

    expect(isEditorLocked(world, lockedHidden)).toBe(true);
    expect(isEditorHidden(world, lockedHidden)).toBe(true);
    expect(isEditorInspectable(world, lockedHidden)).toBe(true);
    expect(isEditorEditable(world, lockedHidden)).toBe(false);
    expect(isEditorPickTarget(world, lockedHidden)).toBe(false);
    expect(isEditorTransformTarget(world, lockedHidden)).toBe(false);
  });

  it("returns false for dead entities", () => {
    const world = createWorld(testRegistry);
    const entity = world.createEntity();
    world.destroyEntity(entity);

    expect(isEditorSelectable(world, entity)).toBe(false);
    expect(isEditorInspectable(world, entity)).toBe(false);
    expect(isEditorEditable(world, entity)).toBe(false);
    expect(isEditorPickTarget(world, entity)).toBe(false);
    expect(isEditorTransformTarget(world, entity)).toBe(false);
  });

  it("reads hovered entities from session tags", () => {
    const world = createWorld(testRegistry);
    const first = world.createEntity();
    const second = world.createEntity();

    expect(getEditorHoveredEntity(world)).toBeNull();

    world.setComponent(first, EDITOR_HOVERED);
    expect(isEditorHovered(world, first)).toBe(true);
    expect(getEditorHoveredEntity(world)).toBe(first);

    world.setComponent(second, EDITOR_HOVERED);
    expect(getEditorHoveredEntity(world)).toBe(first);

    world.setComponent(first, EDITOR_SELECTABLE, {
      enabled: false,
      priority: 0,
    });
    expect(getEditorHoveredEntity(world)).toBe(second);
  });

  it("reads inspector focus from session resources", () => {
    const world = createWorld(testRegistry, { resources: testResources });
    const entity = world.createEntity();
    const other = world.createEntity();
    world.setComponent(entity, "Meta", { name: "Box" });
    world.setComponent(other, "Meta", { name: "Ground" });

    expect(getEditorInspectorFocus(world)).toBeNull();

    setEditorInspectorFocusState(world, {
      entity,
      componentType: "Meta",
    });
    expect(world.getResource(EDITOR_INSPECTOR_FOCUS)).toEqual({
      entity,
      componentType: "Meta",
    });
    expect(getEditorInspectorFocus(world)).toEqual({
      entity,
      componentType: "Meta",
    });

    setEditorInspectorFocusState(world, {
      entity,
      componentType: "MissingComponent",
    });
    expect(getEditorInspectorFocus(world)).toBeNull();

    setEditorInspectorFocusState(world, {
      entity: other,
      componentType: "Meta",
    });
    world.setComponent(other, EDITOR_SELECTABLE, {
      enabled: false,
      priority: 0,
    });
    expect(getEditorInspectorFocus(world)).toBeNull();
  });

  it("reads inspector panel state from session resources", () => {
    const world = createWorld(testRegistry, { resources: testResources });

    expect(getEditorInspectorPanelState(world)).toEqual({
      expandedComponentTypes: ["Transform3D"],
    });

    setEditorInspectorPanelState(world, {
      expandedComponentTypes: ["Meta", "Transform3D", "Meta"],
    });
    expect(world.getResource(EDITOR_INSPECTOR_PANELS)).toEqual({
      expandedComponentTypes: ["Meta", "Transform3D"],
    });
    expect(getEditorInspectorPanelState(world)).toEqual({
      expandedComponentTypes: ["Meta", "Transform3D"],
    });

    setEditorInspectorPanelState(world, {
      expandedComponentTypes: [],
    });
    expect(world.getResource(EDITOR_INSPECTOR_PANELS)).toEqual({
      expandedComponentTypes: [],
    });
    expect(getEditorInspectorPanelState(world)).toEqual({
      expandedComponentTypes: [],
    });
  });

  it("reads inspection targets from session resources", () => {
    const world = createWorld(testRegistry, { resources: testResources });
    const entity = world.createEntity();

    setEditorInspectionTarget(world, {
      kind: "file",
      path: "textures/checker.png",
      name: "checker.png",
      assetType: null,
      stableUri: "asset:textures-checker",
    });
    expect(world.getResource(EDITOR_INSPECTION_TARGET)).toEqual({
      kind: "file",
      path: "textures/checker.png",
      name: "checker.png",
      stableUri: "asset:textures-checker",
    });
    expect(getEditorInspectionTarget(world)).toEqual({
      kind: "file",
      path: "textures/checker.png",
      name: "checker.png",
      assetType: null,
      stableUri: "asset:textures-checker",
    });
    expect(getEditorInspectedAsset(world)?.kind).toBe("file");

    setEditorInspectionTarget(world, {
      kind: "folder",
      path: "textures",
      name: "textures",
      fileCount: 3,
      itemCount: 4,
    });
    expect(getEditorInspectionTarget(world)).toEqual({
      kind: "folder",
      path: "textures",
      name: "textures",
      fileCount: 3,
      itemCount: 4,
    });

    setEditorInspectionTarget(world, { kind: "entity", entity });
    expect(getEditorInspectionTarget(world)).toEqual({
      kind: "entity",
      entity,
    });

    world.setComponent(entity, EDITOR_SELECTABLE, {
      enabled: false,
      priority: 0,
    });
    expect(getEditorInspectionTarget(world)).toBeNull();

    world.setResource(EDITOR_INSPECTION_TARGET, {
      kind: "subasset",
      path: "models/robot.glb",
      name: "Robot Mesh",
      parentPath: "models/robot.glb",
      parentName: "robot.glb",
      stableUri: "asset:robot#mesh/0",
      subId: "mesh/0",
      subKind: "mesh",
      detail: "2 primitives",
    });
    expect(getEditorInspectionTarget(world)).toEqual({
      kind: "subasset",
      path: "models/robot.glb",
      name: "Robot Mesh",
      parentPath: "models/robot.glb",
      parentName: "robot.glb",
      stableUri: "asset:robot#mesh/0",
      subId: "mesh/0",
      subKind: "mesh",
      detail: "2 primitives",
    });

    setEditorInspectionTarget(world, null);
    expect(world.getResource(EDITOR_INSPECTION_TARGET)).toEqual({});
    expect(getEditorInspectionTarget(world)).toBeNull();
  });

  it("reads drag intent from session resources", () => {
    const world = createWorld(testRegistry, { resources: testResources });
    const entity = world.createEntity();
    const target = world.createEntity();

    setEditorDragIntent(world, {
      kind: "entity",
      source: "hierarchy",
      entity,
      entities: [entity, target, entity],
      label: "Box",
      effect: "move",
      target: {
        kind: "hierarchy-entity",
        entity: target,
        position: "inside",
        effect: "move",
        label: "Move inside Ground",
        valid: true,
      },
    });

    expect(world.getResource(EDITOR_DRAG_INTENT)).toEqual({
      kind: "entity",
      source: "hierarchy",
      entity,
      entities: [entity, target],
      label: "Box",
      effect: "move",
      targetKind: "hierarchy-entity",
      targetEntity: target,
      targetPosition: "inside",
      targetEffect: "move",
      targetLabel: "Move inside Ground",
      targetValid: true,
    });
    expect(getEditorDragIntent(world)).toEqual({
      kind: "entity",
      source: "hierarchy",
      entity,
      entities: [entity, target],
      label: "Box",
      effect: "move",
      target: {
        kind: "hierarchy-entity",
        entity: target,
        position: "inside",
        effect: "move",
        label: "Move inside Ground",
        valid: true,
      },
    });

    setEditorDragIntent(world, {
      kind: "asset",
      source: "asset-browser",
      path: "textures/checker.png",
      uri: "asset:textures-checker",
      assetType: null,
      label: "checker.png",
      effect: "copy",
      target: {
        kind: "viewport",
        effect: "create",
        label: "Create texture plane",
        valid: true,
      },
    });
    expect(world.getResource(EDITOR_DRAG_INTENT)).toEqual({
      kind: "asset",
      source: "asset-browser",
      path: "textures/checker.png",
      uri: "asset:textures-checker",
      label: "checker.png",
      effect: "copy",
      targetKind: "viewport",
      targetEffect: "create",
      targetLabel: "Create texture plane",
      targetValid: true,
    });
    expect(getEditorDragIntent(world)).toEqual({
      kind: "asset",
      source: "asset-browser",
      path: "textures/checker.png",
      uri: "asset:textures-checker",
      assetType: null,
      label: "checker.png",
      effect: "copy",
      target: {
        kind: "viewport",
        effect: "create",
        label: "Create texture plane",
        valid: true,
      },
    });

    setEditorDragIntent(world, null);
    expect(world.getResource(EDITOR_DRAG_INTENT)).toEqual({});
    expect(getEditorDragIntent(world)).toBeNull();
  });

  it("normalizes tool state from session resources", () => {
    const world = createWorld(testRegistry, { resources: testResources });

    expect(getEditorToolState(world)).toEqual({
      mode: "translate",
      space: "world",
      snap: { translate: null, rotate: null, scale: null },
    });

    setEditorToolState(world, {
      mode: "rotate",
      space: "local",
      snap: { translate: 0.5, rotate: 15, scale: null },
    });
    expect(world.getResource(EDITOR_TOOL_STATE)).toEqual({
      mode: "rotate",
      space: "local",
      snap: { translate: 0.5, rotate: 15 },
    });
    expect(getEditorToolState(world)).toEqual({
      mode: "rotate",
      space: "local",
      snap: { translate: 0.5, rotate: 15, scale: null },
    });

    world.setResource(EDITOR_TOOL_STATE, {
      mode: "invalid",
      space: "bad",
      snap: { translate: -1, rotate: Number.NaN, scale: 0.25 },
    } as never);
    expect(getEditorToolState(world)).toEqual({
      mode: "translate",
      space: "world",
      snap: { translate: null, rotate: null, scale: 0.25 },
    });
  });

  it("reads asset browser session state from resources", () => {
    const world = createWorld(testRegistry, { resources: testResources });

    expect(getEditorAssetBrowserState(world)).toEqual({
      currentFolderPath: "",
    });

    setEditorAssetBrowserState(world, {
      currentFolderPath: "models/characters",
    });
    expect(world.getResource(EDITOR_ASSET_BROWSER)).toEqual({
      currentFolderPath: "models/characters",
    });
    expect(getEditorAssetBrowserState(world)).toEqual({
      currentFolderPath: "models/characters",
    });

    setEditorAssetBrowserState(world, { currentFolderPath: "" });
    expect(world.getResource(EDITOR_ASSET_BROWSER)).toEqual({});
    expect(getEditorAssetBrowserState(world)).toEqual({
      currentFolderPath: "",
    });
  });
});
