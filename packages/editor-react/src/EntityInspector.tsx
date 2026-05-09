import { type ChangeEvent, useEffect, useRef, useState } from "react";
import {
  X,
  ChevronRight,
  ChevronDown,
  RefreshCw,
} from "lucide-react";
import {
  useAssetDiagnostics,
  useAssetManifestStore,
  useAssetDiagnosticsStore,
  useEditorCommandStack,
  useEditorHierarchy,
  useEditorStore,
  useEditorWorld,
  useProjectFolder,
  useSelectedEntities,
  useSelectedEntity,
} from "./EditorReactContext";
import { getDefault } from "@fnayr/ecs";
import type {
  EcsWorld,
  Hierarchy,
  ObjectSchema,
  OptionalSchema,
  SchemaLike,
  TaggedUnionSchema,
  TupleSchema,
} from "@fnayr/ecs";
import type {
  MeshRendererData,
  ModelRendererData,
} from "@fnayr/three-engine";
import type { AssetDiagnostic, AssetManifestStore } from "@fnayr/editor-assets";
import {
  AssetDiagnosticIcon,
  AssetStatusBadge,
  assetDiagnosticStatusClass,
  assetDiagnosticStatusLabel,
  getWorstDiagnosticStatus,
} from "./AssetDiagnosticsBadge";
import { AssetInspector } from "./AssetInspector";
import { useAssetInspector } from "./AssetInspectorContext";
import { MeshRendererInspector } from "./MeshRendererInspector";
import { ModelRendererInspector } from "./ModelRendererInspector";
import { SchemaField } from "./fields/SchemaField";
import {
  MIXED_VALUE,
  isMixedValue,
} from "./fields/mixedValue";
import {
  createCompositeCommand,
  createRemoveComponentCommand,
  createSetComponentCommand,
  createSetComponentSnapshotsCommand,
  cloneTransform3D,
  getWorldTransform3D,
  identityTransform3D,
  isTransform3DLike,
  localTransformForWorldTransform3D,
  type Transform3DLike,
} from "@fnayr/editor-core";
import { getEditorMaterialGraph } from "@fnayr/editor-assets";

type ComponentKey = string;
export type TransformInspectorSpace = "local" | "world";
type ComponentValueSnapshot =
  | { exists: true; data: unknown }
  | { exists: false };

type ComponentDragEdit = {
  entities: number[];
  type: ComponentKey;
  previous: Map<number, ComponentValueSnapshot>;
  cleanup: () => void;
};

function cloneInspectorValue<T>(value: T): T {
  if (isMixedValue(value)) {
    return value;
  }
  if (isTransform3DLike(value)) {
    return cloneTransform3D(value) as T;
  }
  if (value === undefined || value === null) {
    return value;
  }
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function inspectorValuesEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function getInspectorSelectionEntities({
  world,
  selectedEntity,
  selectedEntities,
}: {
  world: EcsWorld<any>;
  selectedEntity: number | null;
  selectedEntities: readonly number[];
}): number[] {
  const entities = selectedEntities.filter((entity) => world.isAlive(entity));
  if (
    entities.length === 0 &&
    selectedEntity !== null &&
    world.isAlive(selectedEntity)
  ) {
    return [selectedEntity];
  }
  return entities;
}

export function getSharedComponentTypes(
  world: EcsWorld<any>,
  entities: readonly number[]
): string[] {
  const allKeys = Object.keys(world.registry);
  if (entities.length === 0) {
    return [];
  }
  return allKeys.filter((type) =>
    entities.every((entity) => world.hasComponent(entity, type))
  );
}

export function getAddableComponentTypes(
  world: EcsWorld<any>,
  entities: readonly number[]
): string[] {
  const allKeys = Object.keys(world.registry);
  if (entities.length === 0) {
    return [];
  }
  return allKeys.filter((type) =>
    entities.some((entity) => !world.hasComponent(entity, type))
  );
}

export function getMixedInspectorValue(
  schema: SchemaLike,
  values: readonly unknown[]
): unknown {
  if (values.length === 0) {
    return MIXED_VALUE;
  }
  if (values.every((value) => inspectorValuesEqual(value, values[0]))) {
    return cloneInspectorValue(values[0]);
  }

  switch (schema.type) {
    case "object": {
      if (!values.every(isRecord)) {
        return MIXED_VALUE;
      }
      const objectSchema = schema as ObjectSchema;
      const first = cloneInspectorValue(values[0]) as Record<string, unknown>;
      const next: Record<string, unknown> = { ...first };
      for (const [key, propSchema] of Object.entries(objectSchema.properties)) {
        next[key] = getMixedInspectorValue(
          propSchema as SchemaLike,
          values.map((value) => (value as Record<string, unknown>)[key])
        );
      }
      return next;
    }
    case "tuple": {
      const tupleSchema = schema as TupleSchema;
      if (
        tupleSchema.meta?.kind === "color" ||
        tupleSchema.meta?.kind === "euler" ||
        !values.every(
          (value) =>
            Array.isArray(value) && value.length === tupleSchema.items.length
        )
      ) {
        return MIXED_VALUE;
      }
      return tupleSchema.items.map((itemSchema, index) =>
        getMixedInspectorValue(
          itemSchema,
          values.map((value) => (value as unknown[])[index])
        )
      );
    }
    case "optional": {
      const optionalSchema = schema as OptionalSchema;
      const enabled = values.map((value) => value !== undefined && value !== null);
      if (!enabled.every((value) => value === enabled[0])) {
        return MIXED_VALUE;
      }
      return enabled[0]
        ? getMixedInspectorValue(optionalSchema.inner, values)
        : cloneInspectorValue(values[0]);
    }
    case "taggedUnion": {
      const taggedUnion = schema as TaggedUnionSchema;
      const tagKey = taggedUnion.tag ?? "kind";
      if (!values.every(isRecord)) {
        return MIXED_VALUE;
      }
      const activeVariant = (values[0] as Record<string, unknown>)[tagKey];
      if (
        typeof activeVariant !== "string" ||
        !values.every(
          (value) => (value as Record<string, unknown>)[tagKey] === activeVariant
        )
      ) {
        return MIXED_VALUE;
      }
      const variantSchema = taggedUnion.variants[activeVariant];
      if (!variantSchema) {
        return MIXED_VALUE;
      }
      const first = cloneInspectorValue(values[0]) as Record<string, unknown>;
      const next: Record<string, unknown> = { ...first, [tagKey]: activeVariant };
      for (const [key, propSchema] of Object.entries(variantSchema.properties)) {
        if (key === tagKey) {
          continue;
        }
        next[key] = getMixedInspectorValue(
          propSchema as SchemaLike,
          values.map((value) => (value as Record<string, unknown>)[key])
        );
      }
      return next;
    }
    default:
      return MIXED_VALUE;
  }
}

export function applyMixedInspectorValue({
  schema,
  base,
  value,
}: {
  schema: SchemaLike;
  base: unknown;
  value: unknown;
}): unknown {
  if (isMixedValue(value)) {
    return cloneInspectorValue(base);
  }

  switch (schema.type) {
    case "object": {
      if (!isRecord(base) || !isRecord(value)) {
        return cloneInspectorValue(value);
      }
      const objectSchema = schema as ObjectSchema;
      const next: Record<string, unknown> = { ...cloneInspectorValue(base) };
      for (const [key, propSchema] of Object.entries(objectSchema.properties)) {
        if (key in value) {
          next[key] = applyMixedInspectorValue({
            schema: propSchema as SchemaLike,
            base: base[key],
            value: value[key],
          });
        }
      }
      return next;
    }
    case "tuple": {
      const tupleSchema = schema as TupleSchema;
      if (!Array.isArray(base) || !Array.isArray(value)) {
        return cloneInspectorValue(value);
      }
      return tupleSchema.items.map((itemSchema, index) =>
        applyMixedInspectorValue({
          schema: itemSchema,
          base: base[index],
          value: value[index],
        })
      );
    }
    case "optional": {
      const optionalSchema = schema as OptionalSchema;
      if (value === undefined || value === null) {
        return value;
      }
      if (base === undefined || base === null) {
        return cloneInspectorValue(value);
      }
      return applyMixedInspectorValue({
        schema: optionalSchema.inner,
        base,
        value,
      });
    }
    case "taggedUnion": {
      if (!isRecord(base) || !isRecord(value)) {
        return cloneInspectorValue(value);
      }
      const taggedUnion = schema as TaggedUnionSchema;
      const tagKey = taggedUnion.tag ?? "kind";
      const activeVariant = value[tagKey];
      if (
        typeof activeVariant !== "string" ||
        base[tagKey] !== activeVariant ||
        !taggedUnion.variants[activeVariant]
      ) {
        return cloneInspectorValue(value);
      }
      const variantSchema = taggedUnion.variants[activeVariant];
      const next: Record<string, unknown> = {
        ...cloneInspectorValue(base),
        [tagKey]: activeVariant,
      };
      for (const [key, propSchema] of Object.entries(variantSchema.properties)) {
        if (key !== tagKey && key in value) {
          next[key] = applyMixedInspectorValue({
            schema: propSchema as SchemaLike,
            base: base[key],
            value: value[key],
          });
        }
      }
      return next;
    }
    default:
      return cloneInspectorValue(value);
  }
}

export function getTransformInspectorValue({
  world,
  hierarchy,
  entity,
  value,
  space,
}: {
  world: EcsWorld<any>;
  hierarchy: Hierarchy<any>;
  entity: number;
  value: unknown;
  space: TransformInspectorSpace;
}): unknown {
  if (space !== "world" || !isTransform3DLike(value)) {
    return value;
  }
  return getWorldTransform3D(world, hierarchy, entity);
}

export function getLocalTransformFromInspectorValue({
  world,
  hierarchy,
  entity,
  value,
  space,
}: {
  world: EcsWorld<any>;
  hierarchy: Hierarchy<any>;
  entity: number;
  value: unknown;
  space: TransformInspectorSpace;
}): unknown {
  if (space !== "world" || !isTransform3DLike(value)) {
    return value;
  }

  const parent = hierarchy.getParent(entity);
  const parentWorld =
    parent === undefined || !world.isAlive(parent)
      ? cloneTransform3D(identityTransform3D)
      : getWorldTransform3D(world, hierarchy, parent);
  return localTransformForWorldTransform3D(
    parentWorld,
    cloneTransform3D(value) as Transform3DLike
  );
}

function AssetDiagnosticSummary({
  diagnostics,
}: {
  diagnostics: AssetDiagnostic[];
}) {
  const status = getWorstDiagnosticStatus(diagnostics);
  if (!status) {
    return null;
  }

  return (
    <AssetStatusBadge
      testId={`asset-diagnostics-summary-${diagnostics[0]?.componentType}`}
      status={status}
      title={`${diagnostics.length} runtime asset${diagnostics.length === 1 ? "" : "s"}`}
    />
  );
}

function AssetDiagnosticsPanel({
  diagnostics,
  onRetry,
}: {
  diagnostics: AssetDiagnostic[];
  onRetry: (diagnostic: AssetDiagnostic) => void;
}) {
  if (diagnostics.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="asset-diagnostics"
      className="mt-3 border-t border-subtle pt-2"
    >
      <div className="mb-1.5 flex items-center justify-between text-header uppercase tracking-widest text-muted">
        <span>Assets</span>
      </div>
      <div className="flex flex-col gap-1.5">
        {diagnostics.map((diagnostic) => (
          <div
            key={`${diagnostic.componentType}:${diagnostic.pathKey}:${diagnostic.uri}:${diagnostic.sub ?? ""}`}
            data-testid={`asset-diagnostic-${diagnostic.componentType}-${diagnostic.pathKey.replace(/[^a-zA-Z0-9_-]+/g, "-")}`}
            className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded border border-subtle bg-surface/40 px-2 py-1.5"
          >
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none ${assetDiagnosticStatusClass(
                    diagnostic.status
                  )}`}
                >
                  <AssetDiagnosticIcon status={diagnostic.status} />
                  {assetDiagnosticStatusLabel(diagnostic.status)}
                </span>
                <span className="truncate text-label font-medium text-secondary">
                  {diagnostic.label}
                </span>
              </div>
              <div className="mt-1 grid gap-0.5 text-label text-muted">
                <div className="min-w-0 truncate font-mono">
                  {diagnostic.type}:{diagnostic.uri}
                  {diagnostic.sub ? `#${diagnostic.sub}` : ""}
                </div>
                {diagnostic.resolvedUri !== diagnostic.uri && (
                  <div className="min-w-0 truncate font-mono text-muted/80">
                    {diagnostic.resolvedUri}
                  </div>
                )}
                {diagnostic.error && (
                  <div className="min-w-0 text-danger">
                    {diagnostic.error}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onRetry(diagnostic)}
              disabled={diagnostic.status !== "error"}
              title="Retry asset"
              className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-surface hover:text-primary disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-muted"
            >
              <RefreshCw size={12} strokeWidth={2} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function EmptyInspector({ label }: { label: string }) {
  return (
    <div className="h-full min-h-0 flex flex-col">
      <div className="px-3 py-2 text-muted font-medium uppercase tracking-widest text-header border-b border-subtle flex items-center gap-2 shrink-0">
        <span>Inspector</span>
        <span className="text-header font-mono text-muted/60 font-normal normal-case tracking-normal">
          none
        </span>
      </div>
      <div className="flex flex-1 items-center justify-center px-3 text-center text-muted">
        <span className="text-label">{label}</span>
      </div>
    </div>
  );
}

export function getInitialCollapsedComponents(
  registry: Record<string, unknown>
): Record<string, boolean> {
  const initial: Record<string, boolean> = {};
  for (const key of Object.keys(registry)) {
    if (key !== "Transform3D") {
      initial[key] = true;
    }
  }
  return initial;
}

export function getComponentDefaultValue({
  type,
  schema,
  variant,
  assetManifestStore,
  projectFolderOpen,
}: {
  type: string;
  schema: SchemaLike;
  variant?: string;
  assetManifestStore: AssetManifestStore;
  projectFolderOpen: boolean;
}): unknown {
  if (variant !== undefined) {
    const taggedUnion = schema as TaggedUnionSchema;
    return getDefault(taggedUnion.variants[variant]);
  }

  if (type === "MeshRenderer") {
    return {
      ...(getDefault(schema) as MeshRendererData),
      material: getEditorMaterialGraph(
        assetManifestStore,
        "default",
        projectFolderOpen
      ),
    };
  }

  return getDefault(schema);
}

export function EntityInspector() {
  const world = useEditorWorld();
  const hierarchy = useEditorHierarchy();
  const store = useEditorStore();
  const commandStack = useEditorCommandStack();
  const assetDiagnostics = useAssetDiagnosticsStore();
  const projectFolder = useProjectFolder();
  const assetManifestStore = useAssetManifestStore();
  const selectedEntity = useSelectedEntity();
  const selectedEntities = useSelectedEntities();
  const { selectedAsset } = useAssetInspector();
  const diagnostics = useAssetDiagnostics(selectedEntity);
  const componentDragEditRef = useRef<ComponentDragEdit | null>(null);
  const selectedComponentType =
    selectedEntity === null ? null : store.getSelectedComponentType();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() =>
    getInitialCollapsedComponents(world.registry)
  );
  const [transformSpace, setTransformSpace] =
    useState<TransformInspectorSpace>("local");

  useEffect(
    () => () => {
      componentDragEditRef.current?.cleanup();
      componentDragEditRef.current = null;
    },
    []
  );

  useEffect(() => {
    if (selectedEntity === null || !selectedComponentType) {
      return;
    }

    setCollapsed((prev) =>
      prev[selectedComponentType] === false
        ? prev
        : { ...prev, [selectedComponentType]: false }
    );
    store.clearSelectedComponentType();
  }, [selectedComponentType, selectedEntity, store]);

  if (selectedAsset) {
    return <AssetInspector />;
  }

  if (selectedEntity === null) {
    return <EmptyInspector label="No selection" />;
  }

  if (!world.isAlive(selectedEntity)) {
    return <EmptyInspector label="Entity not alive" />;
  }

  const inspectedEntities = getInspectorSelectionEntities({
    world,
    selectedEntity,
    selectedEntities,
  });
  const isBatchSelection = inspectedEntities.length > 1;
  const componentTypes = getSharedComponentTypes(
    world,
    inspectedEntities
  ) as ComponentKey[];
  const availableComponents = getAddableComponentTypes(
    world,
    inspectedEntities
  ) as ComponentKey[];

  function entitiesWithComponent(type: ComponentKey): number[] {
    return inspectedEntities.filter((entity) => world.hasComponent(entity, type));
  }

  function getComponentDisplayValue(
    entity: number,
    type: ComponentKey,
    data: unknown
  ): unknown {
    return type === "Transform3D"
      ? getTransformInspectorValue({
          world,
          hierarchy,
          entity,
          value: data,
          space: transformSpace,
        })
      : data;
  }

  function getComponentLocalValue(
    entity: number,
    type: ComponentKey,
    value: unknown
  ): unknown {
    return type === "Transform3D"
      ? getLocalTransformFromInspectorValue({
          world,
          hierarchy,
          entity,
          value,
          space: transformSpace,
        })
      : value;
  }

  function getComponentInspectorValue(
    type: ComponentKey,
    schema: SchemaLike
  ): unknown {
    const entities = entitiesWithComponent(type);
    const values = entities.map((entity) =>
      getComponentDisplayValue(
        entity,
        type,
        world.getComponent(entity, type)
      )
    );
    return getMixedInspectorValue(schema, values);
  }

  function createBatchComponentEditCommand(
    type: ComponentKey,
    schema: SchemaLike,
    inspectorValue: unknown,
    label = `Edit ${type}`
  ) {
    const edits = entitiesWithComponent(type).map((entity) => {
      const base = world.getComponent(entity, type);
      const displayBase = getComponentDisplayValue(entity, type, base);
      const displayNext = applyMixedInspectorValue({
        schema,
        base: displayBase,
        value: inspectorValue,
      });
      const next = getComponentLocalValue(entity, type, displayNext);
      return {
        entity,
        type,
        previous: snapshotComponentValue(entity, type),
        next: { exists: true, data: next } as const,
      };
    });
    return createSetComponentSnapshotsCommand(world, edits as never, label);
  }

  function previewBatchComponentEdit(
    type: ComponentKey,
    schema: SchemaLike,
    inspectorValue: unknown
  ): void {
    store.runWithoutDirty(() => {
      for (const entity of entitiesWithComponent(type)) {
        const base = world.getComponent(entity, type);
        const displayBase = getComponentDisplayValue(entity, type, base);
        const displayNext = applyMixedInspectorValue({
          schema,
          base: displayBase,
          value: inspectorValue,
        });
        world.setComponent(
          entity,
          type,
          getComponentLocalValue(entity, type, displayNext) as never
        );
      }
    });
  }

  function focusAddedComponent(type: ComponentKey): void {
    setCollapsed((prev) => ({ ...prev, [type]: false }));
    store.clearSelectedComponentType();
  }

  function commandLabelForSelection(single: string, batch: string): string {
    return inspectedEntities.length > 1 ? batch : single;
  }

  const headerEntityLabel = isBatchSelection
    ? inspectedEntities.map((entity) => `#${entity}`).join(", ")
    : `#${selectedEntity}`;

  if (inspectedEntities.length === 0) {
    return <EmptyInspector label="No live selected entities" />;
  }

  // The add menu lists components that are absent from at least one selected
  // entity; executing it fills in only the missing entities.

  function handleAddComponent(e: ChangeEvent<HTMLSelectElement>) {
    const raw = e.target.value;
    if (!raw) return;

    // Format: "ComponentKey" or "ComponentKey::variantName"
    const sepIdx = raw.indexOf("::");
    if (sepIdx === -1) {
      const type = raw as ComponentKey;
      const schema = world.registry[type] as SchemaLike;
      const defaultValue = getComponentDefaultValue({
        type,
        schema,
        assetManifestStore,
        projectFolderOpen: projectFolder.isOpen,
      });
      const command = createCompositeCommand(
        commandLabelForSelection(`Add ${type}`, `Add ${type} to Selection`),
        inspectedEntities
          .filter((entity) => !world.hasComponent(entity, type))
          .map((entity) =>
            createSetComponentCommand(
              world,
              entity,
              type,
              defaultValue as never,
              `Add ${type}`
            )
          )
      );
      if (commandStack.execute(command)) {
        focusAddedComponent(type);
      }
    } else {
      const type = raw.slice(0, sepIdx) as ComponentKey;
      const variant = raw.slice(sepIdx + 2);
      const schema = world.registry[type] as unknown as TaggedUnionSchema;
      const defaultValue = getComponentDefaultValue({
        type,
        schema,
        variant,
        assetManifestStore,
        projectFolderOpen: projectFolder.isOpen,
      });
      const command = createCompositeCommand(
        commandLabelForSelection(`Add ${type}`, `Add ${type} to Selection`),
        inspectedEntities
          .filter((entity) => !world.hasComponent(entity, type))
          .map((entity) =>
            createSetComponentCommand(
              world,
              entity,
              type,
              defaultValue as never,
              `Add ${type}`
            )
          )
      );
      if (commandStack.execute(command)) {
        focusAddedComponent(type);
      }
    }
  }

  function handleRemoveComponent(type: ComponentKey) {
    commandStack.execute(
      createCompositeCommand(
        commandLabelForSelection(`Remove ${type}`, `Remove ${type} from Selection`),
        entitiesWithComponent(type).map((entity) =>
          createRemoveComponentCommand(world, entity, type)
        )
      )
    );
  }

  function snapshotComponentValue(
    entity: number,
    type: ComponentKey
  ): ComponentValueSnapshot {
    if (!world.isAlive(entity) || !world.hasComponent(entity, type)) {
      return { exists: false };
    }
    return {
      exists: true,
      data: cloneInspectorValue(world.getComponent(entity, type)),
    };
  }

  function beginComponentDragEdit(type: ComponentKey) {
    if (selectedEntity === null || type !== "Transform3D") {
      return;
    }
    componentDragEditRef.current?.cleanup();
    const commit = () => commitComponentDragEdit(type);
    window.addEventListener("pointerup", commit, { once: true });
    window.addEventListener("pointercancel", commit, { once: true });
    const previous = new Map<number, ComponentValueSnapshot>();
    for (const entity of entitiesWithComponent(type)) {
      previous.set(entity, snapshotComponentValue(entity, type));
    }
    componentDragEditRef.current = {
      entities: entitiesWithComponent(type),
      type,
      previous,
      cleanup: () => {
        window.removeEventListener("pointerup", commit);
        window.removeEventListener("pointercancel", commit);
      },
    };
  }

  function commitComponentDragEdit(type: ComponentKey) {
    const edit = componentDragEditRef.current;
    if (!edit || edit.type !== type) {
      return;
    }
    edit.cleanup();
    componentDragEditRef.current = null;
    commandStack.execute(
      createSetComponentSnapshotsCommand(
        world,
        edit.entities.map((entity) => ({
          entity,
          type: edit.type,
          previous: edit.previous.get(entity) ?? { exists: false },
          next: snapshotComponentValue(entity, edit.type),
        })) as never,
        commandLabelForSelection("Edit Transform", "Edit Transforms")
      )
    );
  }

  return (
    <div>
      {/* Panel header */}
      <div className="px-3 py-2 text-muted font-medium uppercase tracking-widest text-header border-b border-subtle flex items-center gap-2">
        <span>Inspector</span>
        <span className="text-header font-mono text-muted/60 font-normal normal-case tracking-normal">{headerEntityLabel}</span>
        {isBatchSelection && (
          <span className="ml-auto text-header text-muted/60 font-normal normal-case tracking-normal">
            {inspectedEntities.length} selected
          </span>
        )}
      </div>

      {componentTypes.map((type) => {
        const schema = world.registry[type] as SchemaLike;
        const data = world.getComponent(selectedEntity, type);
        const inspectorValue = getComponentInspectorValue(type, schema);
        const isCollapsed = collapsed[type];
        const isTransform3D = type === "Transform3D";
        const componentDiagnostics = diagnostics.filter(
          (diagnostic) => diagnostic.componentType === type
        );
        const handleComponentChange = (newValue: unknown) => {
          const activeEdit = componentDragEditRef.current;
          if (
            activeEdit &&
            activeEdit.type === type
          ) {
            previewBatchComponentEdit(type, schema, newValue);
            return;
          }

          commandStack.execute(
            createBatchComponentEditCommand(
              type,
              schema,
              newValue,
              commandLabelForSelection(`Edit ${type}`, `Edit ${type} on Selection`)
            )
          );
        };
        const handleTransformInspectorChange = (newValue: unknown) => {
          handleComponentChange(newValue);
        };

        return (
          <div key={type} className="border-b border-subtle">
            {/* Component header */}
            <div
              data-testid={`component-header-${type}`}
              className="px-3 py-1.5 bg-surface/50 text-primary text-body flex items-center justify-between cursor-pointer select-none hover:bg-surface"
              onClick={() =>
                setCollapsed((prev) => ({ ...prev, [type]: !prev[type] }))
              }
            >
              <span className="flex items-center gap-1.5 font-medium">
                {isCollapsed ? (
                  <ChevronRight size={11} strokeWidth={2} className="text-muted" />
                ) : (
                  <ChevronDown size={11} strokeWidth={2} className="text-muted" />
                )}
                {type}
                <AssetDiagnosticSummary diagnostics={componentDiagnostics} />
              </span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleRemoveComponent(type);
                }}
                className="text-muted hover:text-danger cursor-pointer p-0.5 rounded hover:bg-danger-dim"
                title={`Remove ${type}`}
              >
                <X size={11} strokeWidth={2} />
              </button>
            </div>
            {!isCollapsed && (
              <div className="px-3 py-2">
                {type === "MeshRenderer" && !isBatchSelection ? (
                  <MeshRendererInspector
                    value={data as MeshRendererData}
                    onChange={handleComponentChange as (value: MeshRendererData) => void}
                  />
                ) : type === "ModelRenderer" && !isBatchSelection ? (
                  <ModelRendererInspector
                    value={data as ModelRendererData}
                    diagnostics={componentDiagnostics}
                    onChange={handleComponentChange as (value: ModelRendererData) => void}
                  />
                ) : isTransform3D && isTransform3DLike(data) ? (
                  <div className="flex flex-col gap-2">
                    <div className="inline-grid w-fit grid-cols-2 overflow-hidden rounded border border-subtle">
                      {(["local", "world"] as const).map((space) => (
                        <button
                          key={space}
                          type="button"
                          onClick={() => setTransformSpace(space)}
                          className={`px-2 py-1 text-label capitalize ${
                            transformSpace === space
                              ? "bg-selected text-primary"
                              : "text-muted hover:bg-surface hover:text-secondary"
                          }`}
                        >
                          {space}
                        </button>
                      ))}
                    </div>
                    <SchemaField
                      value={inspectorValue}
                      schema={schema}
                      onDragStart={() => beginComponentDragEdit(type)}
                      onDragEnd={() => commitComponentDragEdit(type)}
                      onChange={handleTransformInspectorChange}
                    />
                  </div>
                ) : (
                  <SchemaField
                    value={inspectorValue}
                    schema={schema}
                    onDragStart={
                      isTransform3D
                        ? () => beginComponentDragEdit(type)
                        : undefined
                    }
                    onDragEnd={
                      isTransform3D
                        ? () => commitComponentDragEdit(type)
                        : undefined
                    }
                    onChange={handleComponentChange}
                  />
                )}
                <AssetDiagnosticsPanel
                  diagnostics={componentDiagnostics}
                  onRetry={(diagnostic) => assetDiagnostics.retry(diagnostic)}
                />
              </div>
            )}
          </div>
        );
      })}

      {availableComponents.length > 0 && (
        <div className="px-3 py-2.5">
          <select
            onChange={handleAddComponent}
            value=""
            className="w-full bg-surface text-secondary text-body px-2 py-1.5 border border-subtle rounded cursor-pointer outline-none focus:border-focus hover:border-border"
          >
            <option value="" disabled>
              + Add Component...
            </option>
            {availableComponents.map((type) => {
              const schema = world.registry[type] as SchemaLike;
              if (schema.type === "taggedUnion") {
                const tu = schema as TaggedUnionSchema;
                return (
                  <optgroup key={type} label={type}>
                    {Object.keys(tu.variants).map((variant) => (
                      <option key={variant} value={`${type}::${variant}`}>
                        {variant}
                      </option>
                    ))}
                  </optgroup>
                );
              }
              return (
                <option key={type} value={type}>
                  {type}
                </option>
              );
            })}
          </select>
        </div>
      )}
    </div>
  );
}
