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
export const EDITOR_TOOL_STATE = "EditorToolState";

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
      focusedComponentType: s.optional(s.string()),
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
  EditorToolState,
} as const;

export type EditorSelectionState = {
  primary?: number;
  order: number[];
  focusedComponentType?: string;
};

export type EditorInspectorFocusState = {
  entity?: number;
  componentType?: string;
};

export type EditorInspectorFocusTarget = {
  entity: number;
  componentType: string;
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

const DEFAULT_EDITOR_TOOL_STATE: EditorToolStateValue = {
  mode: "translate",
  space: "world",
  snap: {
    translate: null,
    rotate: null,
    scale: null,
  },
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
  if (state.focusedComponentType !== undefined) {
    next.focusedComponentType = state.focusedComponentType;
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

function isEditorTransformMode(value: unknown): value is EditorTransformMode {
  return EDITOR_TRANSFORM_MODES.includes(value as EditorTransformMode);
}

function isEditorTransformSpace(value: unknown): value is EditorTransformSpace {
  return EDITOR_TRANSFORM_SPACES.includes(value as EditorTransformSpace);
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

export function getEditorFocusedComponentType(world: unknown): string | null {
  return getEditorSelectionState(world)?.focusedComponentType ?? null;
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
