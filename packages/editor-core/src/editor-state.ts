import {
  defineSchema,
  s,
  type ComponentRegistry,
  type ComponentType,
  type EcsWorld,
  type ResourceRegistry,
  type World,
} from "@fnayr/ecs";

export const EDITOR_SELECTED = "EditorSelected";
export const EDITOR_HOVERED = "EditorHovered";
export const EDITOR_SELECTABLE = "EditorSelectable";
export const EDITOR_LOCKED = "EditorLocked";
export const EDITOR_HIDDEN = "EditorHidden";
export const EDITOR_SELECTION = "EditorSelection";
export const EDITOR_INSPECTOR_FOCUS = "EditorInspectorFocus";
export const EDITOR_INSPECTOR_PANELS = "EditorInspectorPanels";
export const EDITOR_TOOL_STATE = "EditorToolState";
export const EDITOR_INSPECTION_TARGET = "EditorInspectionTarget";
export const EDITOR_DRAG_INTENT = "EditorDragIntent";
export const EDITOR_ASSET_BROWSER = "EditorAssetBrowser";

const sessionMeta = {
  scope: "editor",
  persistence: "session",
  dirty: false,
  affectsEntityList: false,
} as const;

const authoringMeta = {
  scope: "editor",
  persistence: "authoring",
  dirty: true,
} as const;

export const EditorSelected = defineSchema({
  type: "tag",
  meta: sessionMeta,
});

export const EditorHovered = defineSchema({
  type: "tag",
  meta: sessionMeta,
});

export const EditorSelectable = defineSchema(
  s.object(
    {
      enabled: s.boolean({ default: true }),
      priority: s.number({ default: 0 }),
    },
    { meta: authoringMeta }
  )
);

export const EditorLocked = defineSchema({
  type: "tag",
  meta: authoringMeta,
});

export const EditorHidden = defineSchema({
  type: "tag",
  meta: authoringMeta,
});

export const EditorSelection = defineSchema(
  s.object(
    {
      primary: s.optional(s.number({ integer: true })),
      order: s.array(s.number({ integer: true })),
    },
    { meta: sessionMeta }
  )
);

export const EditorInspectorFocus = defineSchema(
  s.object(
    {
      entity: s.optional(s.number({ integer: true })),
      componentType: s.optional(s.string()),
    },
    { meta: sessionMeta }
  )
);

export const EditorInspectorPanels = defineSchema(
  s.object(
    {
      expandedComponentTypes: s.optional(s.array(s.string())),
    },
    { meta: sessionMeta }
  )
);

export const EditorToolState = defineSchema(
  s.object(
    {
      mode: s.enum(["translate", "rotate", "scale"] as const, {
        default: "translate",
      }),
      space: s.enum(["world", "local"] as const, { default: "world" }),
      snap: s.object({
        translate: s.optional(s.number({ finite: true })),
        rotate: s.optional(s.number({ finite: true })),
        scale: s.optional(s.number({ finite: true })),
      }),
    },
    { meta: sessionMeta }
  )
);

export const EditorInspectionTarget = defineSchema(
  s.object(
    {
      kind: s.optional(
        s.enum(["entity", "file", "folder", "subasset"] as const)
      ),
      entity: s.optional(s.number({ integer: true })),
      path: s.optional(s.string()),
      name: s.optional(s.string()),
      assetType: s.optional(s.string()),
      stableUri: s.optional(s.string()),
      catalogId: s.optional(s.string()),
      catalogLabel: s.optional(s.string()),
      fileCount: s.optional(s.number({ integer: true })),
      itemCount: s.optional(s.number({ integer: true })),
      parentPath: s.optional(s.string()),
      parentName: s.optional(s.string()),
      subId: s.optional(s.string()),
      subKind: s.optional(s.string()),
      detail: s.optional(s.string()),
    },
    { meta: sessionMeta }
  )
);

export const EditorDragIntent = defineSchema(
  s.object(
    {
      kind: s.optional(
        s.enum(["asset", "entity", "external-file"] as const)
      ),
      source: s.optional(s.string()),
      entity: s.optional(s.number({ integer: true })),
      entities: s.optional(s.array(s.number({ integer: true }))),
      path: s.optional(s.string()),
      uri: s.optional(s.string()),
      assetType: s.optional(s.string()),
      sub: s.optional(s.string()),
      label: s.optional(s.string()),
      effect: s.optional(
        s.enum(["copy", "move", "create", "assign"] as const)
      ),
      targetKind: s.optional(
        s.enum(
          [
            "viewport",
            "hierarchy-root",
            "hierarchy-entity",
            "asset-browser-root",
            "asset-browser-folder",
            "asset-ref",
            "material-slot",
            "texture-slot",
          ] as const
        )
      ),
      targetEntity: s.optional(s.number({ integer: true })),
      targetPath: s.optional(s.string()),
      targetPosition: s.optional(
        s.enum(["before", "inside", "after"] as const)
      ),
      targetEffect: s.optional(
        s.enum(["copy", "move", "create", "assign"] as const)
      ),
      targetLabel: s.optional(s.string()),
      targetValid: s.optional(s.boolean()),
    },
    { meta: sessionMeta }
  )
);

export const EditorAssetBrowser = defineSchema(
  s.object(
    {
      currentFolderPath: s.optional(s.string()),
    },
    { meta: sessionMeta }
  )
);

export const editorStateRegistry = {
  EditorSelected,
  EditorHovered,
  EditorSelectable,
  EditorLocked,
  EditorHidden,
} as const;

export const editorStateResources = {
  EditorSelection,
  EditorInspectorFocus,
  EditorInspectorPanels,
  EditorToolState,
  EditorInspectionTarget,
  EditorDragIntent,
  EditorAssetBrowser,
} as const;

export type EditorSelectionState = {
  primary?: number;
  order: number[];
};

export type EditorInspectorFocusState = {
  entity?: number;
  componentType?: string;
};

export type EditorInspectorFocusTarget = {
  entity: number;
  componentType: string;
};

export type EditorInspectorPanelStateResource = {
  expandedComponentTypes?: string[];
};

export type EditorInspectorPanelStateValue = {
  expandedComponentTypes: string[];
};

export type EditorTransformMode = "translate" | "rotate" | "scale";
export type EditorTransformSpace = "world" | "local";
export type EditorTransformSnapState = Record<EditorTransformMode, number | null>;
export type EditorToolStateResource = {
  mode: EditorTransformMode;
  space: EditorTransformSpace;
  snap: Partial<Record<EditorTransformMode, number>>;
};
export type EditorToolStateValue = {
  mode: EditorTransformMode;
  space: EditorTransformSpace;
  snap: EditorTransformSnapState;
};

export type EditorAssetBrowserStateResource = {
  currentFolderPath?: string;
};

export type EditorAssetBrowserStateValue = {
  currentFolderPath: string;
};

export type EditorInspectionKind = "entity" | "file" | "folder" | "subasset";

export type EditorInspectionTargetResource = {
  kind?: EditorInspectionKind;
  entity?: number;
  path?: string;
  name?: string;
  assetType?: string;
  stableUri?: string;
  catalogId?: string;
  catalogLabel?: string;
  fileCount?: number;
  itemCount?: number;
  parentPath?: string;
  parentName?: string;
  subId?: string;
  subKind?: string;
  detail?: string;
};

export type EditorEntityInspectionTarget = {
  kind: "entity";
  entity: number;
};

export type EditorFileInspectionTarget = {
  kind: "file";
  path: string;
  name: string;
  assetType: string | null;
  stableUri: string;
  catalogId?: string;
  catalogLabel?: string;
};

export type EditorFolderInspectionTarget = {
  kind: "folder";
  path: string;
  name: string;
  fileCount: number;
  itemCount: number;
};

export type EditorSubAssetInspectionTarget = {
  kind: "subasset";
  path: string;
  name: string;
  parentPath: string;
  parentName: string;
  stableUri: string;
  subId: string;
  subKind: string;
  detail: string;
};

export type EditorAssetInspectionTarget =
  | EditorFileInspectionTarget
  | EditorFolderInspectionTarget
  | EditorSubAssetInspectionTarget;

export type EditorInspectionTargetValue =
  | EditorEntityInspectionTarget
  | EditorAssetInspectionTarget;

export type EditorDragSourceKind = "asset" | "entity" | "external-file";
export type EditorDragEffect = "copy" | "move" | "create" | "assign";
export type EditorDragTargetKind =
  | "viewport"
  | "hierarchy-root"
  | "hierarchy-entity"
  | "asset-browser-root"
  | "asset-browser-folder"
  | "asset-ref"
  | "material-slot"
  | "texture-slot";
export type EditorDragTargetPosition = "before" | "inside" | "after";

export type EditorDragIntentResource = {
  kind?: EditorDragSourceKind;
  source?: string;
  entity?: number;
  entities?: number[];
  path?: string;
  uri?: string;
  assetType?: string;
  sub?: string;
  label?: string;
  effect?: EditorDragEffect;
  targetKind?: EditorDragTargetKind;
  targetEntity?: number;
  targetPath?: string;
  targetPosition?: EditorDragTargetPosition;
  targetEffect?: EditorDragEffect;
  targetLabel?: string;
  targetValid?: boolean;
};

export type EditorDragIntentTarget = {
  kind: EditorDragTargetKind;
  entity?: number;
  path?: string;
  position?: EditorDragTargetPosition;
  effect?: EditorDragEffect;
  label?: string;
  valid: boolean;
};

export type EditorDragIntentValue = {
  kind: EditorDragSourceKind;
  source?: string;
  entity?: number;
  entities?: number[];
  path?: string;
  uri?: string;
  assetType?: string | null;
  sub?: string;
  label?: string;
  effect?: EditorDragEffect;
  target?: EditorDragIntentTarget;
};

type EditorToolStateInput = {
  mode?: unknown;
  space?: unknown;
  snap?: Partial<Record<EditorTransformMode, unknown>>;
};

const EDITOR_TRANSFORM_MODES: readonly EditorTransformMode[] = [
  "translate",
  "rotate",
  "scale",
];

const EDITOR_TRANSFORM_SPACES: readonly EditorTransformSpace[] = [
  "world",
  "local",
];

const EDITOR_INSPECTION_KINDS: readonly EditorInspectionKind[] = [
  "entity",
  "file",
  "folder",
  "subasset",
];

const EDITOR_DRAG_SOURCE_KINDS: readonly EditorDragSourceKind[] = [
  "asset",
  "entity",
  "external-file",
];

const EDITOR_DRAG_EFFECTS: readonly EditorDragEffect[] = [
  "copy",
  "move",
  "create",
  "assign",
];

const EDITOR_DRAG_TARGET_KINDS: readonly EditorDragTargetKind[] = [
  "viewport",
  "hierarchy-root",
  "hierarchy-entity",
  "asset-browser-root",
  "asset-browser-folder",
  "asset-ref",
  "material-slot",
  "texture-slot",
];

const EDITOR_DRAG_TARGET_POSITIONS: readonly EditorDragTargetPosition[] = [
  "before",
  "inside",
  "after",
];

const DEFAULT_EDITOR_TOOL_STATE: EditorToolStateValue = {
  mode: "translate",
  space: "world",
  snap: {
    translate: null,
    rotate: null,
    scale: null,
  },
};

const DEFAULT_EDITOR_INSPECTOR_PANEL_STATE: EditorInspectorPanelStateValue = {
  expandedComponentTypes: ["Transform3D"],
};

const DEFAULT_EDITOR_ASSET_BROWSER_STATE: EditorAssetBrowserStateValue = {
  currentFolderPath: "",
};

type ComponentPresenceWorld<R extends ComponentRegistry> = Pick<
  World<R>,
  "registry" | "isAlive" | "hasComponent"
>;

type ComponentAccessWorld<R extends ComponentRegistry> = Pick<
  World<R>,
  "registry" | "isAlive" | "hasComponent" | "getComponent"
>;

const hasOwn = (value: object, key: PropertyKey): boolean =>
  Object.prototype.hasOwnProperty.call(value, key);

export function hasEditorComponentType<R extends ComponentRegistry>(
  world: Pick<World<R>, "registry">,
  type: string
): boolean {
  return hasOwn(world.registry, type);
}

export function hasEditorResourceType(world: unknown, type: string): boolean {
  const resourceRegistry = (world as { resourceRegistry?: ResourceRegistry })
    .resourceRegistry;
  return Boolean(resourceRegistry && hasOwn(resourceRegistry, type));
}

export function getEditorSelectionState(
  world: unknown
): EditorSelectionState | null {
  if (!hasEditorResourceType(world, EDITOR_SELECTION)) {
    return null;
  }
  const state = (world as { getResource(type: string): unknown }).getResource(
    EDITOR_SELECTION
  ) as EditorSelectionState | undefined;
  return state ?? { order: [] };
}

export function setEditorSelectionState(
  world: unknown,
  state: EditorSelectionState
): void {
  if (!hasEditorResourceType(world, EDITOR_SELECTION)) {
    return;
  }
  const next: EditorSelectionState = {
    order: [...state.order],
  };
  if (state.primary !== undefined) {
    next.primary = state.primary;
  }
  (world as { setResource(type: string, data: unknown): void }).setResource(
    EDITOR_SELECTION,
    next
  );
}

export function getEditorInspectorFocusState(
  world: unknown
): EditorInspectorFocusState | null {
  if (!hasEditorResourceType(world, EDITOR_INSPECTOR_FOCUS)) {
    return null;
  }
  const state = (world as { getResource(type: string): unknown }).getResource(
    EDITOR_INSPECTOR_FOCUS
  ) as EditorInspectorFocusState | undefined;
  return state ?? {};
}

export function setEditorInspectorFocusState(
  world: unknown,
  state: EditorInspectorFocusState
): void {
  if (!hasEditorResourceType(world, EDITOR_INSPECTOR_FOCUS)) {
    return;
  }
  const next: EditorInspectorFocusState = {};
  if (state.entity !== undefined) {
    next.entity = state.entity;
  }
  if (state.componentType !== undefined) {
    next.componentType = state.componentType;
  }
  (world as { setResource(type: string, data: unknown): void }).setResource(
    EDITOR_INSPECTOR_FOCUS,
    next
  );
}

function uniqueStrings(values: readonly unknown[] | undefined): string[] {
  return Array.from(new Set((values ?? []).filter(isString)));
}

export function cloneEditorInspectorPanelState(
  state: EditorInspectorPanelStateValue
): EditorInspectorPanelStateValue {
  return { expandedComponentTypes: [...state.expandedComponentTypes] };
}

export function getDefaultEditorInspectorPanelState(): EditorInspectorPanelStateValue {
  return cloneEditorInspectorPanelState(
    DEFAULT_EDITOR_INSPECTOR_PANEL_STATE
  );
}

export function normalizeEditorInspectorPanelState(
  state: Partial<EditorInspectorPanelStateResource> | null | undefined
): EditorInspectorPanelStateValue {
  return {
    expandedComponentTypes: Array.isArray(state?.expandedComponentTypes)
      ? uniqueStrings(state.expandedComponentTypes)
      : [...DEFAULT_EDITOR_INSPECTOR_PANEL_STATE.expandedComponentTypes],
  };
}

export function toEditorInspectorPanelStateResource(
  state: EditorInspectorPanelStateValue
): EditorInspectorPanelStateResource {
  return {
    expandedComponentTypes: uniqueStrings(state.expandedComponentTypes),
  };
}

export function getEditorInspectorPanelState(
  world: unknown
): EditorInspectorPanelStateValue {
  if (!hasEditorResourceType(world, EDITOR_INSPECTOR_PANELS)) {
    return getDefaultEditorInspectorPanelState();
  }
  const state = (world as { getResource(type: string): unknown }).getResource(
    EDITOR_INSPECTOR_PANELS
  ) as EditorInspectorPanelStateResource | undefined;
  return normalizeEditorInspectorPanelState(state);
}

export function setEditorInspectorPanelState(
  world: unknown,
  state: EditorInspectorPanelStateValue
): void {
  if (!hasEditorResourceType(world, EDITOR_INSPECTOR_PANELS)) {
    return;
  }
  (world as { setResource(type: string, data: unknown): void }).setResource(
    EDITOR_INSPECTOR_PANELS,
    toEditorInspectorPanelStateResource(state)
  );
}

function isEditorTransformMode(value: unknown): value is EditorTransformMode {
  return EDITOR_TRANSFORM_MODES.includes(value as EditorTransformMode);
}

function isEditorTransformSpace(value: unknown): value is EditorTransformSpace {
  return EDITOR_TRANSFORM_SPACES.includes(value as EditorTransformSpace);
}

function isEditorInspectionKind(value: unknown): value is EditorInspectionKind {
  return EDITOR_INSPECTION_KINDS.includes(value as EditorInspectionKind);
}

function isEditorDragSourceKind(
  value: unknown
): value is EditorDragSourceKind {
  return EDITOR_DRAG_SOURCE_KINDS.includes(value as EditorDragSourceKind);
}

function isEditorDragEffect(value: unknown): value is EditorDragEffect {
  return EDITOR_DRAG_EFFECTS.includes(value as EditorDragEffect);
}

function isEditorDragTargetKind(
  value: unknown
): value is EditorDragTargetKind {
  return EDITOR_DRAG_TARGET_KINDS.includes(value as EditorDragTargetKind);
}

function isEditorDragTargetPosition(
  value: unknown
): value is EditorDragTargetPosition {
  return EDITOR_DRAG_TARGET_POSITIONS.includes(
    value as EditorDragTargetPosition
  );
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function normalizeSnapValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

export function cloneEditorToolState(
  state: EditorToolStateValue
): EditorToolStateValue {
  return {
    mode: state.mode,
    space: state.space,
    snap: { ...state.snap },
  };
}

export function getDefaultEditorToolState(): EditorToolStateValue {
  return cloneEditorToolState(DEFAULT_EDITOR_TOOL_STATE);
}

export function cloneEditorAssetBrowserState(
  state: EditorAssetBrowserStateValue
): EditorAssetBrowserStateValue {
  return { currentFolderPath: state.currentFolderPath };
}

export function getDefaultEditorAssetBrowserState(): EditorAssetBrowserStateValue {
  return cloneEditorAssetBrowserState(DEFAULT_EDITOR_ASSET_BROWSER_STATE);
}

export function normalizeEditorToolState(
  state: EditorToolStateInput | null | undefined
): EditorToolStateValue {
  const snap = state?.snap ?? {};
  return {
    mode: isEditorTransformMode(state?.mode)
      ? state.mode
      : DEFAULT_EDITOR_TOOL_STATE.mode,
    space: isEditorTransformSpace(state?.space)
      ? state.space
      : DEFAULT_EDITOR_TOOL_STATE.space,
    snap: {
      translate: normalizeSnapValue(snap.translate),
      rotate: normalizeSnapValue(snap.rotate),
      scale: normalizeSnapValue(snap.scale),
    },
  };
}

export function toEditorToolStateResource(
  state: EditorToolStateValue
): EditorToolStateResource {
  const snap: EditorToolStateResource["snap"] = {};
  for (const mode of EDITOR_TRANSFORM_MODES) {
    const value = normalizeSnapValue(state.snap[mode]);
    if (value !== null) {
      snap[mode] = value;
    }
  }
  return {
    mode: state.mode,
    space: state.space,
    snap,
  };
}

export function getEditorToolState(world: unknown): EditorToolStateValue {
  if (!hasEditorResourceType(world, EDITOR_TOOL_STATE)) {
    return getDefaultEditorToolState();
  }
  const state = (world as { getResource(type: string): unknown }).getResource(
    EDITOR_TOOL_STATE
  ) as Partial<EditorToolStateValue> | undefined;
  return normalizeEditorToolState(state);
}

export function setEditorToolState(
  world: unknown,
  state: EditorToolStateValue
): void {
  if (!hasEditorResourceType(world, EDITOR_TOOL_STATE)) {
    return;
  }
  (world as { setResource(type: string, data: unknown): void }).setResource(
    EDITOR_TOOL_STATE,
    toEditorToolStateResource(normalizeEditorToolState(state))
  );
}

export function normalizeEditorAssetBrowserState(
  state: Partial<EditorAssetBrowserStateResource> | null | undefined
): EditorAssetBrowserStateValue {
  return {
    currentFolderPath: isString(state?.currentFolderPath)
      ? state.currentFolderPath
      : DEFAULT_EDITOR_ASSET_BROWSER_STATE.currentFolderPath,
  };
}

export function toEditorAssetBrowserStateResource(
  state: EditorAssetBrowserStateValue
): EditorAssetBrowserStateResource {
  const normalized = normalizeEditorAssetBrowserState(state);
  return normalized.currentFolderPath
    ? { currentFolderPath: normalized.currentFolderPath }
    : {};
}

export function getEditorAssetBrowserState(
  world: unknown
): EditorAssetBrowserStateValue {
  if (!hasEditorResourceType(world, EDITOR_ASSET_BROWSER)) {
    return getDefaultEditorAssetBrowserState();
  }
  const state = (world as { getResource(type: string): unknown }).getResource(
    EDITOR_ASSET_BROWSER
  ) as EditorAssetBrowserStateResource | undefined;
  return normalizeEditorAssetBrowserState(state);
}

export function setEditorAssetBrowserState(
  world: unknown,
  state: EditorAssetBrowserStateValue
): void {
  if (!hasEditorResourceType(world, EDITOR_ASSET_BROWSER)) {
    return;
  }
  (world as { setResource(type: string, data: unknown): void }).setResource(
    EDITOR_ASSET_BROWSER,
    toEditorAssetBrowserStateResource(state)
  );
}

export function cloneEditorInspectionTarget(
  target: EditorInspectionTargetValue
): EditorInspectionTargetValue {
  return { ...target };
}

export function cloneEditorDragIntent(
  intent: EditorDragIntentValue
): EditorDragIntentValue {
  return {
    ...intent,
    ...(intent.entities !== undefined
      ? { entities: [...intent.entities] }
      : {}),
    ...(intent.target !== undefined ? { target: { ...intent.target } } : {}),
  };
}

export function getEditorInspectionTargetState(
  world: unknown
): EditorInspectionTargetResource | null {
  if (!hasEditorResourceType(world, EDITOR_INSPECTION_TARGET)) {
    return null;
  }
  const state = (world as { getResource(type: string): unknown }).getResource(
    EDITOR_INSPECTION_TARGET
  ) as EditorInspectionTargetResource | undefined;
  return state ?? {};
}

export function setEditorInspectionTargetState(
  world: unknown,
  state: EditorInspectionTargetResource
): void {
  if (!hasEditorResourceType(world, EDITOR_INSPECTION_TARGET)) {
    return;
  }

  const next: EditorInspectionTargetResource = {};
  if (isEditorInspectionKind(state.kind)) {
    next.kind = state.kind;
  }
  if (isInteger(state.entity)) {
    next.entity = state.entity;
  }
  if (isString(state.path)) {
    next.path = state.path;
  }
  if (isString(state.name)) {
    next.name = state.name;
  }
  if (isString(state.assetType)) {
    next.assetType = state.assetType;
  }
  if (isString(state.stableUri)) {
    next.stableUri = state.stableUri;
  }
  if (isString(state.catalogId)) {
    next.catalogId = state.catalogId;
  }
  if (isString(state.catalogLabel)) {
    next.catalogLabel = state.catalogLabel;
  }
  if (isInteger(state.fileCount)) {
    next.fileCount = state.fileCount;
  }
  if (isInteger(state.itemCount)) {
    next.itemCount = state.itemCount;
  }
  if (isString(state.parentPath)) {
    next.parentPath = state.parentPath;
  }
  if (isString(state.parentName)) {
    next.parentName = state.parentName;
  }
  if (isString(state.subId)) {
    next.subId = state.subId;
  }
  if (isString(state.subKind)) {
    next.subKind = state.subKind;
  }
  if (isString(state.detail)) {
    next.detail = state.detail;
  }

  (world as { setResource(type: string, data: unknown): void }).setResource(
    EDITOR_INSPECTION_TARGET,
    next
  );
}

export function setEditorInspectionTarget(
  world: unknown,
  target: EditorInspectionTargetValue | null
): void {
  if (target === null) {
    setEditorInspectionTargetState(world, {});
    return;
  }

  if (target.kind === "entity") {
    setEditorInspectionTargetState(world, target);
    return;
  }

  if (target.kind === "file") {
    setEditorInspectionTargetState(world, {
      kind: "file",
      path: target.path,
      name: target.name,
      ...(target.assetType !== null ? { assetType: target.assetType } : {}),
      stableUri: target.stableUri,
      ...(target.catalogId !== undefined ? { catalogId: target.catalogId } : {}),
      ...(target.catalogLabel !== undefined
        ? { catalogLabel: target.catalogLabel }
        : {}),
    });
    return;
  }

  setEditorInspectionTargetState(world, target);
}

export function getEditorInspectionTarget<R extends ComponentRegistry>(
  world: EcsWorld<R>
): EditorInspectionTargetValue | null {
  const state = getEditorInspectionTargetState(world);
  if (!state) {
    return null;
  }

  if (state.kind === "entity") {
    if (
      !isInteger(state.entity) ||
      !world.isAlive(state.entity) ||
      !isEditorInspectable(world, state.entity)
    ) {
      return null;
    }
    return { kind: "entity", entity: state.entity };
  }

  if (state.kind === "file") {
    if (
      !isString(state.path) ||
      !isString(state.name) ||
      !isString(state.stableUri) ||
      (state.assetType !== undefined && !isString(state.assetType))
    ) {
      return null;
    }
    return {
      kind: "file",
      path: state.path,
      name: state.name,
      assetType: state.assetType ?? null,
      stableUri: state.stableUri,
      ...(state.catalogId !== undefined ? { catalogId: state.catalogId } : {}),
      ...(state.catalogLabel !== undefined
        ? { catalogLabel: state.catalogLabel }
        : {}),
    };
  }

  if (state.kind === "folder") {
    if (
      !isString(state.path) ||
      !isString(state.name) ||
      !isInteger(state.fileCount) ||
      !isInteger(state.itemCount)
    ) {
      return null;
    }
    return {
      kind: "folder",
      path: state.path,
      name: state.name,
      fileCount: state.fileCount,
      itemCount: state.itemCount,
    };
  }

  if (state.kind === "subasset") {
    if (
      !isString(state.path) ||
      !isString(state.name) ||
      !isString(state.parentPath) ||
      !isString(state.parentName) ||
      !isString(state.stableUri) ||
      !isString(state.subId) ||
      !isString(state.subKind) ||
      !isString(state.detail)
    ) {
      return null;
    }
    return {
      kind: "subasset",
      path: state.path,
      name: state.name,
      parentPath: state.parentPath,
      parentName: state.parentName,
      stableUri: state.stableUri,
      subId: state.subId,
      subKind: state.subKind,
      detail: state.detail,
    };
  }

  return null;
}

export function getEditorInspectedAsset<R extends ComponentRegistry>(
  world: EcsWorld<R>
): EditorAssetInspectionTarget | null {
  const target = getEditorInspectionTarget(world);
  return target?.kind === "file" ||
    target?.kind === "folder" ||
    target?.kind === "subasset"
    ? target
    : null;
}

export function getEditorDragIntentState(
  world: unknown
): EditorDragIntentResource | null {
  if (!hasEditorResourceType(world, EDITOR_DRAG_INTENT)) {
    return null;
  }
  const state = (world as { getResource(type: string): unknown }).getResource(
    EDITOR_DRAG_INTENT
  ) as EditorDragIntentResource | undefined;
  return state ?? {};
}

export function setEditorDragIntentState(
  world: unknown,
  state: EditorDragIntentResource
): void {
  if (!hasEditorResourceType(world, EDITOR_DRAG_INTENT)) {
    return;
  }

  const next: EditorDragIntentResource = {};
  if (isEditorDragSourceKind(state.kind)) {
    next.kind = state.kind;
  }
  if (isString(state.source)) {
    next.source = state.source;
  }
  if (isInteger(state.entity)) {
    next.entity = state.entity;
  }
  if (Array.isArray(state.entities)) {
    const entities = Array.from(new Set(state.entities.filter(isInteger)));
    if (entities.length > 0) {
      next.entities = entities;
    }
  }
  if (isString(state.path)) {
    next.path = state.path;
  }
  if (isString(state.uri)) {
    next.uri = state.uri;
  }
  if (isString(state.assetType)) {
    next.assetType = state.assetType;
  }
  if (isString(state.sub)) {
    next.sub = state.sub;
  }
  if (isString(state.label)) {
    next.label = state.label;
  }
  if (isEditorDragEffect(state.effect)) {
    next.effect = state.effect;
  }
  if (isEditorDragTargetKind(state.targetKind)) {
    next.targetKind = state.targetKind;
  }
  if (isInteger(state.targetEntity)) {
    next.targetEntity = state.targetEntity;
  }
  if (isString(state.targetPath)) {
    next.targetPath = state.targetPath;
  }
  if (isEditorDragTargetPosition(state.targetPosition)) {
    next.targetPosition = state.targetPosition;
  }
  if (isEditorDragEffect(state.targetEffect)) {
    next.targetEffect = state.targetEffect;
  }
  if (isString(state.targetLabel)) {
    next.targetLabel = state.targetLabel;
  }
  if (typeof state.targetValid === "boolean") {
    next.targetValid = state.targetValid;
  }

  (world as { setResource(type: string, data: unknown): void }).setResource(
    EDITOR_DRAG_INTENT,
    next
  );
}

function editorDragTargetFromState<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  state: EditorDragIntentResource
): EditorDragIntentTarget | undefined {
  if (!isEditorDragTargetKind(state.targetKind)) {
    return undefined;
  }

  const target: EditorDragIntentTarget = {
    kind: state.targetKind,
    valid: state.targetValid === true,
  };
  if (isInteger(state.targetEntity)) {
    if (!world.isAlive(state.targetEntity)) {
      return state.targetKind === "hierarchy-entity" ? undefined : target;
    }
    target.entity = state.targetEntity;
  } else if (state.targetKind === "hierarchy-entity") {
    return undefined;
  }
  if (isString(state.targetPath)) {
    target.path = state.targetPath;
  }
  if (isEditorDragTargetPosition(state.targetPosition)) {
    target.position = state.targetPosition;
  }
  if (isEditorDragEffect(state.targetEffect)) {
    target.effect = state.targetEffect;
  }
  if (isString(state.targetLabel)) {
    target.label = state.targetLabel;
  }
  return target;
}

export function normalizeEditorDragIntent<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  intent: EditorDragIntentValue | null
): EditorDragIntentValue | null {
  if (intent === null) {
    return null;
  }

  const target = intent.target
    ? editorDragTargetFromState(world, {
        targetKind: intent.target.kind,
        ...(intent.target.entity !== undefined
          ? { targetEntity: intent.target.entity }
          : {}),
        ...(intent.target.path !== undefined
          ? { targetPath: intent.target.path }
          : {}),
        ...(intent.target.position !== undefined
          ? { targetPosition: intent.target.position }
          : {}),
        ...(intent.target.effect !== undefined
          ? { targetEffect: intent.target.effect }
          : {}),
        ...(intent.target.label !== undefined
          ? { targetLabel: intent.target.label }
          : {}),
        targetValid: intent.target.valid,
      })
    : undefined;

  if (intent.kind === "entity") {
    if (!isInteger(intent.entity) || !world.isAlive(intent.entity)) {
      return null;
    }
    const entities = Array.from(
      new Set(
        (intent.entities ?? [intent.entity]).filter(
          (entity) => isInteger(entity) && world.isAlive(entity)
        )
      )
    );
    return {
      kind: "entity",
      ...(intent.source !== undefined ? { source: intent.source } : {}),
      entity: intent.entity,
      entities: entities.length > 0 ? entities : [intent.entity],
      ...(intent.label !== undefined ? { label: intent.label } : {}),
      ...(intent.effect !== undefined ? { effect: intent.effect } : {}),
      ...(target !== undefined ? { target } : {}),
    };
  }

  if (intent.kind === "asset") {
    if (
      intent.path === undefined &&
      intent.uri === undefined &&
      intent.label === undefined
    ) {
      return null;
    }
    return {
      kind: "asset",
      ...(intent.source !== undefined ? { source: intent.source } : {}),
      ...(intent.path !== undefined ? { path: intent.path } : {}),
      ...(intent.uri !== undefined ? { uri: intent.uri } : {}),
      assetType: intent.assetType ?? null,
      ...(intent.sub !== undefined ? { sub: intent.sub } : {}),
      ...(intent.label !== undefined ? { label: intent.label } : {}),
      ...(intent.effect !== undefined ? { effect: intent.effect } : {}),
      ...(target !== undefined ? { target } : {}),
    };
  }

  return {
    kind: "external-file",
    ...(intent.source !== undefined ? { source: intent.source } : {}),
    ...(intent.label !== undefined ? { label: intent.label } : {}),
    ...(intent.effect !== undefined ? { effect: intent.effect } : {}),
    ...(target !== undefined ? { target } : {}),
  };
}

export function setEditorDragIntent(
  world: unknown,
  intent: EditorDragIntentValue | null
): void {
  if (intent === null) {
    setEditorDragIntentState(world, {});
    return;
  }

  setEditorDragIntentState(world, {
    kind: intent.kind,
    ...(intent.source !== undefined ? { source: intent.source } : {}),
    ...(intent.entity !== undefined ? { entity: intent.entity } : {}),
    ...(intent.entities !== undefined ? { entities: intent.entities } : {}),
    ...(intent.path !== undefined ? { path: intent.path } : {}),
    ...(intent.uri !== undefined ? { uri: intent.uri } : {}),
    ...(intent.assetType !== undefined && intent.assetType !== null
      ? { assetType: intent.assetType }
      : {}),
    ...(intent.sub !== undefined ? { sub: intent.sub } : {}),
    ...(intent.label !== undefined ? { label: intent.label } : {}),
    ...(intent.effect !== undefined ? { effect: intent.effect } : {}),
    ...(intent.target !== undefined
      ? {
          targetKind: intent.target.kind,
          ...(intent.target.entity !== undefined
            ? { targetEntity: intent.target.entity }
            : {}),
          ...(intent.target.path !== undefined
            ? { targetPath: intent.target.path }
            : {}),
          ...(intent.target.position !== undefined
            ? { targetPosition: intent.target.position }
            : {}),
          ...(intent.target.effect !== undefined
            ? { targetEffect: intent.target.effect }
            : {}),
          ...(intent.target.label !== undefined
            ? { targetLabel: intent.target.label }
            : {}),
          targetValid: intent.target.valid,
        }
      : {}),
  });
}

export function getEditorDragIntent<R extends ComponentRegistry>(
  world: EcsWorld<R>
): EditorDragIntentValue | null {
  const state = getEditorDragIntentState(world);
  if (!state || !isEditorDragSourceKind(state.kind)) {
    return null;
  }

  const target = editorDragTargetFromState(world, state);
  if (state.kind === "entity") {
    if (!isInteger(state.entity) || !world.isAlive(state.entity)) {
      return null;
    }
    const entities = Array.from(
      new Set(
        (state.entities ?? [state.entity]).filter(
          (entity) => isInteger(entity) && world.isAlive(entity)
        )
      )
    );
    return {
      kind: "entity",
      ...(state.source !== undefined ? { source: state.source } : {}),
      entity: state.entity,
      entities: entities.length > 0 ? entities : [state.entity],
      ...(state.label !== undefined ? { label: state.label } : {}),
      ...(state.effect !== undefined ? { effect: state.effect } : {}),
      ...(target !== undefined ? { target } : {}),
    };
  }

  if (state.kind === "asset") {
    if (
      state.path === undefined &&
      state.uri === undefined &&
      state.label === undefined
    ) {
      return null;
    }
    return {
      kind: "asset",
      ...(state.source !== undefined ? { source: state.source } : {}),
      ...(state.path !== undefined ? { path: state.path } : {}),
      ...(state.uri !== undefined ? { uri: state.uri } : {}),
      assetType: state.assetType ?? null,
      ...(state.sub !== undefined ? { sub: state.sub } : {}),
      ...(state.label !== undefined ? { label: state.label } : {}),
      ...(state.effect !== undefined ? { effect: state.effect } : {}),
      ...(target !== undefined ? { target } : {}),
    };
  }

  return {
    kind: "external-file",
    ...(state.source !== undefined ? { source: state.source } : {}),
    ...(state.label !== undefined ? { label: state.label } : {}),
    ...(state.effect !== undefined ? { effect: state.effect } : {}),
    ...(target !== undefined ? { target } : {}),
  };
}

export function getEditorSelectedEntities<R extends ComponentRegistry>(
  world: EcsWorld<R>
): number[] {
  const selectedType = EDITOR_SELECTED as ComponentType<R>;
  const hasSelectedTag = hasEditorComponentType(world, EDITOR_SELECTED);
  const resourceState = getEditorSelectionState(world);
  const selected: number[] = [];
  const seen = new Set<number>();

  if (resourceState) {
    for (const entity of resourceState.order) {
      if (
        !world.isAlive(entity) ||
        !isEditorSelectable(world, entity) ||
        seen.has(entity) ||
        (hasSelectedTag && !world.hasComponent(entity, selectedType))
      ) {
        continue;
      }
      seen.add(entity);
      selected.push(entity);
    }
  }

  if (hasSelectedTag) {
    for (const { entity } of world.query([selectedType] as const)) {
      if (
        !world.isAlive(entity) ||
        !isEditorSelectable(world, entity) ||
        seen.has(entity)
      ) {
        continue;
      }
      seen.add(entity);
      selected.push(entity);
    }
  }

  return selected;
}

export function getEditorPrimarySelectedEntity<R extends ComponentRegistry>(
  world: EcsWorld<R>
): number | null {
  const selected = getEditorSelectedEntities(world);
  if (selected.length === 0) {
    return null;
  }
  const state = getEditorSelectionState(world);
  if (
    state?.primary !== undefined &&
    selected.includes(state.primary) &&
    world.isAlive(state.primary)
  ) {
    return state.primary;
  }
  return selected[selected.length - 1] ?? null;
}

export function getEditorInspectorFocus<R extends ComponentRegistry>(
  world: EcsWorld<R>
): EditorInspectorFocusTarget | null {
  const state = getEditorInspectorFocusState(world);
  if (
    !state ||
    state.entity === undefined ||
    state.componentType === undefined ||
    !world.isAlive(state.entity) ||
    !isEditorInspectable(world, state.entity) ||
    !hasOwn(world.registry, state.componentType) ||
    !world.hasComponent(state.entity, state.componentType as ComponentType<R>)
  ) {
    return null;
  }
  return {
    entity: state.entity,
    componentType: state.componentType,
  };
}

export function isEditorComponentSelected<R extends ComponentRegistry>(
  world: EcsWorld<R>,
  entity: number
): boolean {
  if (hasEditorComponentType(world, EDITOR_SELECTED)) {
    return world.hasComponent(entity, EDITOR_SELECTED as ComponentType<R>);
  }
  return false;
}

export function getEditorHoveredEntity<R extends ComponentRegistry>(
  world: EcsWorld<R>
): number | null {
  if (!hasEditorComponentType(world, EDITOR_HOVERED)) {
    return null;
  }
  for (const { entity } of world.query([EDITOR_HOVERED as ComponentType<R>])) {
    if (isEditorInspectable(world, entity)) {
      return entity;
    }
  }
  return null;
}

export function isEditorHovered<R extends ComponentRegistry>(
  world: ComponentPresenceWorld<R>,
  entity: number
): boolean {
  return (
    world.isAlive(entity) &&
    hasEditorComponentType(world, EDITOR_HOVERED) &&
    world.hasComponent(entity, EDITOR_HOVERED as ComponentType<R>)
  );
}

export function isEditorSelectable<R extends ComponentRegistry>(
  world: ComponentAccessWorld<R>,
  entity: number
): boolean {
  if (!world.isAlive(entity)) {
    return false;
  }
  if (!hasEditorComponentType(world, EDITOR_SELECTABLE)) {
    return true;
  }
  const selectable = world.getComponent(
    entity,
    EDITOR_SELECTABLE as ComponentType<R>
  ) as { enabled?: boolean } | undefined;
  return selectable?.enabled !== false;
}

export function isEditorLocked<R extends ComponentRegistry>(
  world: ComponentPresenceWorld<R>,
  entity: number
): boolean {
  return (
    world.isAlive(entity) &&
    hasEditorComponentType(world, EDITOR_LOCKED) &&
    world.hasComponent(entity, EDITOR_LOCKED as ComponentType<R>)
  );
}

export function isEditorHidden<R extends ComponentRegistry>(
  world: ComponentPresenceWorld<R>,
  entity: number
): boolean {
  return (
    world.isAlive(entity) &&
    hasEditorComponentType(world, EDITOR_HIDDEN) &&
    world.hasComponent(entity, EDITOR_HIDDEN as ComponentType<R>)
  );
}

export function isEditorInspectable<R extends ComponentRegistry>(
  world: ComponentAccessWorld<R>,
  entity: number
): boolean {
  return isEditorSelectable(world, entity);
}

export function isEditorEditable<R extends ComponentRegistry>(
  world: ComponentAccessWorld<R>,
  entity: number
): boolean {
  return isEditorInspectable(world, entity) && !isEditorLocked(world, entity);
}

export function isEditorPickTarget<R extends ComponentRegistry>(
  world: ComponentAccessWorld<R>,
  entity: number
): boolean {
  return isEditorEditable(world, entity) && !isEditorHidden(world, entity);
}

export function isEditorTransformTarget<R extends ComponentRegistry>(
  world: ComponentAccessWorld<R>,
  entity: number
): boolean {
  return isEditorPickTarget(world, entity);
}

export function getEditorTransformTargetEntities<R extends ComponentRegistry>(
  world: EcsWorld<R>
): number[] {
  return getEditorSelectedEntities(world).filter((entity) =>
    isEditorTransformTarget(world, entity)
  );
}

export function shouldPersistEditorComponent<R extends ComponentRegistry>(
  registry: R,
  type: string
): boolean {
  const schema = registry[type as ComponentType<R>];
  return (
    schema?.meta?.persistence !== "session" && schema?.meta?.serialize !== false
  );
}

export function shouldDirtyEditorComponent<R extends ComponentRegistry>(
  registry: R,
  type: string
): boolean {
  const schema = registry[type as ComponentType<R>];
  return schema?.meta?.dirty !== false;
}

export function shouldNotifyEntityListForComponent<R extends ComponentRegistry>(
  registry: R,
  type: string
): boolean {
  const schema = registry[type as ComponentType<R>];
  return schema?.meta?.affectsEntityList !== false;
}
