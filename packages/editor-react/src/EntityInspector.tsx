import {
  type ChangeEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  Lock,
  Unlock,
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
  useEditorToolState,
  useEditorWorld,
  useInspectorFocusedComponent,
  useProjectFolder,
  useSelectedEntities,
  useSelectedEntity,
} from "./EditorReactContext";
import { getDefault } from "@fnayr/ecs";
import type {
  EcsWorld,
  Hierarchy,
  SchemaLike,
  TaggedUnionSchema,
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
  formatAssetDiagnosticError,
  getAssetReferenceDisplay,
  getWorstDiagnosticStatus,
  shouldShowAssetStatus,
} from "./AssetDiagnosticsBadge";
import { AssetInspector } from "./AssetInspector";
import { useAssetInspector } from "./AssetInspectorContext";
import { MeshRendererInspector } from "./MeshRendererInspector";
import { ModelRendererInspector } from "./ModelRendererInspector";
import {
  canAddComponentType,
  createAddComponentAuthoringCommand,
  createComponentAuthoringRepairCommand,
  createRemoveComponentAuthoringCommand,
  getEntityComponentAuthoringDiagnostics,
  getComponentAddOptionGroups,
  getComponentAuthoringPolicy,
  isComponentVisible,
  type ComponentAuthoringDiagnostic,
} from "./componentAuthoringPolicy";
import { SchemaField } from "./fields/SchemaField";
import {
  createSetComponentCommand,
  createSetComponentSnapshotCommand,
  cloneTransform3D,
  getWorldTransform3D,
  identityTransform3D,
  isEditorEditable,
  isEditorInspectable,
  isTransform3DLike,
  localTransformForWorldTransform3D,
  type EditorTransformSpace,
  type Transform3DLike,
} from "@fnayr/editor-core";
import { getEditorMaterialGraph } from "@fnayr/editor-assets";
import {
  createSetEntitiesLockedCommand,
  isEntityLocked,
} from "./editorStateCommands";

type ComponentKey = string;
export type TransformInspectorSpace = EditorTransformSpace;
type ComponentValueSnapshot =
  | { exists: true; data: unknown }
  | { exists: false };

type ComponentDragEdit = {
  entity: number;
  type: ComponentKey;
  previous: ComponentValueSnapshot;
  cleanup: () => void;
};

function cloneInspectorValue<T>(value: T): T {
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
  const assetManifestStore = useAssetManifestStore();
  const visibleDiagnostics = diagnostics.filter((diagnostic) =>
    shouldShowAssetStatus(diagnostic.status)
  );

  if (visibleDiagnostics.length === 0) {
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
        {visibleDiagnostics.map((diagnostic) => (
          <AssetDiagnosticRow
            key={`${diagnostic.componentType}:${diagnostic.pathKey}:${diagnostic.uri}:${diagnostic.sub ?? ""}`}
            diagnostic={diagnostic}
            assetManifestStore={assetManifestStore}
            onRetry={onRetry}
          />
        ))}
      </div>
    </div>
  );
}

function AssetDiagnosticRow({
  diagnostic,
  assetManifestStore,
  onRetry,
}: {
  diagnostic: AssetDiagnostic;
  assetManifestStore: AssetManifestStore;
  onRetry: (diagnostic: AssetDiagnostic) => void;
}) {
  const assetDisplay = getAssetReferenceDisplay(
    assetManifestStore,
    diagnostic.uri
  );
  const assetPath = assetDisplay.path || diagnostic.resolvedUri;
  const title = [
    assetDisplay.title,
    diagnostic.sub ? `Sub asset: ${diagnostic.sub}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <div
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
          <span
            className="truncate text-label font-medium text-secondary"
            title={title}
          >
            {assetDisplay.label}
            {diagnostic.sub ? ` #${diagnostic.sub}` : ""}
          </span>
          <span className="shrink-0 text-label text-muted">
            {diagnostic.type}
          </span>
        </div>
        <div className="mt-1 grid gap-0.5 text-label text-muted">
          {assetPath && assetPath !== assetDisplay.label && (
            <div className="min-w-0 truncate font-mono text-muted/80">
              {assetPath}
            </div>
          )}
          {diagnostic.error && (
            <div className="min-w-0 text-danger">
              {formatAssetDiagnosticError(diagnostic.error)}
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
  );
}

function ComponentAuthoringDiagnosticsPanel({
  diagnostics,
  onRepair,
  disabled = false,
}: {
  diagnostics: ComponentAuthoringDiagnostic[];
  onRepair: (diagnostic: ComponentAuthoringDiagnostic) => void;
  disabled?: boolean;
}) {
  if (diagnostics.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="component-authoring-diagnostics"
      className="border-b border-subtle bg-accent-dim/40 px-3 py-2"
    >
      <div className="flex flex-col gap-1.5">
        {diagnostics.map((diagnostic) => (
          <div
            key={diagnostic.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 text-label"
          >
            <div className="flex min-w-0 items-start gap-1.5 text-accent">
              <AlertTriangle size={12} strokeWidth={2} className="mt-0.5 shrink-0" />
              <span className="min-w-0 text-secondary">
                {diagnostic.message}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onRepair(diagnostic)}
              disabled={disabled}
              className="rounded border border-subtle px-1.5 py-0.5 text-label text-secondary hover:bg-surface hover:text-primary disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-secondary"
              title={diagnostic.repairLabel}
            >
              Repair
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

function InspectorEditFieldset({
  locked,
  children,
}: {
  locked: boolean;
  children: ReactNode;
}) {
  return (
    <fieldset
      disabled={locked}
      aria-disabled={locked}
      className={`m-0 min-w-0 border-0 p-0 ${
        locked ? "pointer-events-none opacity-70" : ""
      }`}
    >
      {children}
    </fieldset>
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
  const inspectorFocusedComponent = useInspectorFocusedComponent();
  const toolState = useEditorToolState();
  const { selectedAsset } = useAssetInspector();
  const diagnostics = useAssetDiagnostics(selectedEntity);
  const componentDragEditRef = useRef<ComponentDragEdit | null>(null);
  const focusedComponentType =
    inspectorFocusedComponent?.entity === selectedEntity
      ? inspectorFocusedComponent.componentType
      : null;
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() =>
    getInitialCollapsedComponents(world.registry)
  );
  const transformSpace = toolState.space;

  useEffect(
    () => () => {
      componentDragEditRef.current?.cleanup();
      componentDragEditRef.current = null;
    },
    []
  );

  useEffect(() => {
    if (selectedEntity === null || !focusedComponentType) {
      return;
    }

    setCollapsed((prev) =>
      prev[focusedComponentType] === false
        ? prev
        : { ...prev, [focusedComponentType]: false }
    );
  }, [focusedComponentType, selectedEntity]);

  if (selectedAsset) {
    return <AssetInspector />;
  }

  if (selectedEntity === null) {
    return <EmptyInspector label="No selection" />;
  }

  if (!world.isAlive(selectedEntity)) {
    return <EmptyInspector label="Entity not alive" />;
  }

  if (!isEditorInspectable(world, selectedEntity)) {
    return <EmptyInspector label="Entity not inspectable" />;
  }

  const allKeys = Object.keys(world.registry) as ComponentKey[];
  const componentTypes = allKeys.filter(
    (type) =>
      world.hasComponent(selectedEntity, type) && isComponentVisible(type)
  );
  const componentAddOptionGroups = getComponentAddOptionGroups(
    world.registry,
    componentTypes
  );
  const authoringDiagnostics = getEntityComponentAuthoringDiagnostics(
    world,
    selectedEntity
  );
  const selectedEntityLocked = isEntityLocked(world, selectedEntity);
  const selectedEntityEditable = isEditorEditable(world, selectedEntity);
  const lockTargets = selectedEntities.filter((entity) =>
    world.isAlive(entity)
  );
  const selectedLocked =
    lockTargets.length > 0 &&
    lockTargets.every((entity) => isEntityLocked(world, entity));
  const lockActionLabel =
    selectedEntities.length > 1
      ? selectedLocked
        ? "Unlock selected entities"
        : "Lock selected entities"
      : selectedLocked
        ? "Unlock entity"
        : "Lock entity";

  function handleAddComponent(e: ChangeEvent<HTMLSelectElement>) {
    if (!selectedEntityEditable) {
      return;
    }

    const raw = e.target.value;
    if (!raw) return;

    // Format: "ComponentKey" or "ComponentKey::variantName"
    const sepIdx = raw.indexOf("::");
    if (sepIdx === -1) {
      const type = raw as ComponentKey;
      if (!canAddComponentType(world.registry, componentTypes, type)) {
        return;
      }

      const schema = world.registry[type] as SchemaLike;
      const defaultValue = getComponentDefaultValue({
        type,
        schema,
        assetManifestStore,
        projectFolderOpen: projectFolder.isOpen,
      });
      const command = createAddComponentAuthoringCommand(
        world,
        selectedEntity!,
        type,
        defaultValue as never,
        `Add ${type}`
      );
      if (commandStack.execute(command)) {
        store.inspectEntityComponent(selectedEntity!, type);
      }
    } else {
      const type = raw.slice(0, sepIdx) as ComponentKey;
      const variant = raw.slice(sepIdx + 2);
      if (!canAddComponentType(world.registry, componentTypes, type)) {
        return;
      }

      const schema = world.registry[type] as unknown as TaggedUnionSchema;
      const defaultValue = getComponentDefaultValue({
        type,
        schema,
        variant,
        assetManifestStore,
        projectFolderOpen: projectFolder.isOpen,
      });
      const command = createAddComponentAuthoringCommand(
        world,
        selectedEntity!,
        type,
        defaultValue as never,
        `Add ${type}`
      );
      if (commandStack.execute(command)) {
        store.inspectEntityComponent(selectedEntity!, type);
      }
    }
  }

  function handleRemoveComponent(type: ComponentKey) {
    if (!selectedEntityEditable) {
      return;
    }

    commandStack.execute(
      createRemoveComponentAuthoringCommand(world, selectedEntity!, type)
    );
  }

  function handleToggleLock() {
    commandStack.execute(
      createSetEntitiesLockedCommand(world, lockTargets, !selectedLocked)
    );
  }

  function handleRepairAuthoringDiagnostic(
    diagnostic: ComponentAuthoringDiagnostic
  ) {
    if (!selectedEntityEditable) {
      return;
    }

    commandStack.execute(
      createComponentAuthoringRepairCommand(world, diagnostic)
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
    if (
      selectedEntity === null ||
      !selectedEntityEditable ||
      type !== "Transform3D"
    ) {
      return;
    }
    componentDragEditRef.current?.cleanup();
    const commit = () => commitComponentDragEdit(type);
    window.addEventListener("pointerup", commit, { once: true });
    window.addEventListener("pointercancel", commit, { once: true });
    componentDragEditRef.current = {
      entity: selectedEntity,
      type,
      previous: snapshotComponentValue(selectedEntity, type),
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
    if (!world.isAlive(edit.entity)) {
      return;
    }
    if (!isEditorEditable(world, edit.entity)) {
      return;
    }

    commandStack.execute(
      createSetComponentSnapshotCommand(
        world,
        edit.entity,
        edit.type,
        edit.previous as never,
        snapshotComponentValue(edit.entity, edit.type) as never,
        "Edit Transform"
      )
    );
  }

  return (
    <div>
      {/* Panel header */}
      <div className="px-3 py-2 text-muted font-medium uppercase tracking-widest text-header border-b border-subtle flex items-center gap-2">
        <span>Inspector</span>
        <span className="text-header font-mono text-muted/60 font-normal normal-case tracking-normal">#{selectedEntity}</span>
        <div className="ml-auto flex items-center gap-2">
          {selectedEntities.length > 1 && (
            <span className="text-header text-muted/60 font-normal normal-case tracking-normal">
              {selectedEntities.length} selected
            </span>
          )}
          <button
            type="button"
            onClick={handleToggleLock}
            className="rounded p-0.5 text-muted hover:bg-surface hover:text-primary"
            title={lockActionLabel}
            aria-label={lockActionLabel}
          >
            {selectedLocked ? (
              <Lock size={13} strokeWidth={2} />
            ) : (
              <Unlock size={13} strokeWidth={2} />
            )}
          </button>
        </div>
      </div>

      <ComponentAuthoringDiagnosticsPanel
        diagnostics={authoringDiagnostics}
        onRepair={handleRepairAuthoringDiagnostic}
        disabled={!selectedEntityEditable}
      />

      {componentTypes.map((type) => {
        const schema = world.registry[type] as SchemaLike;
        const data = world.getComponent(selectedEntity, type);
        const isCollapsed = collapsed[type];
        const isInspectorFocused =
          inspectorFocusedComponent?.entity === selectedEntity &&
          inspectorFocusedComponent.componentType === type;
        const isTransform3D = type === "Transform3D";
        const policy = getComponentAuthoringPolicy(type);
        const componentDiagnostics = diagnostics.filter(
          (diagnostic) => diagnostic.componentType === type
        );
        const handleComponentChange = (newValue: unknown) => {
          if (!selectedEntityEditable) {
            return;
          }

          const activeEdit = componentDragEditRef.current;
          if (
            activeEdit &&
            activeEdit.entity === selectedEntity &&
            activeEdit.type === type
          ) {
            store.runWithoutDirty(() => {
              world.setComponent(selectedEntity, type, newValue as never);
            });
            return;
          }

          commandStack.execute(
            createSetComponentCommand(
              world,
              selectedEntity,
              type,
              newValue as never
            )
          );
        };
        const handleTransformInspectorChange = (newValue: unknown) => {
          handleComponentChange(
            getLocalTransformFromInspectorValue({
              world,
              hierarchy,
              entity: selectedEntity,
              value: newValue,
              space: transformSpace,
            })
          );
        };

        return (
          <div
            key={type}
            className="border-b border-subtle"
            onFocusCapture={() =>
              store.focusInspectorComponent(selectedEntity, type)
            }
            onPointerDownCapture={() =>
              store.focusInspectorComponent(selectedEntity, type)
            }
          >
            {/* Component header */}
            <div
              data-testid={`component-header-${type}`}
              className={`px-3 py-1.5 text-primary text-body flex items-center justify-between cursor-pointer select-none hover:bg-surface ${
                isInspectorFocused ? "bg-selected/70" : "bg-surface/50"
              }`}
              onClick={() => {
                store.focusInspectorComponent(selectedEntity, type);
                setCollapsed((prev) => ({ ...prev, [type]: !prev[type] }));
              }}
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
              {policy.removable && (
                <button
                  type="button"
                  disabled={!selectedEntityEditable}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemoveComponent(type);
                  }}
                  className="cursor-pointer rounded p-0.5 text-muted hover:bg-danger-dim hover:text-danger disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-muted"
                  title={
                    selectedEntityLocked
                      ? `Unlock entity to remove ${policy.label}`
                      : !selectedEntityEditable
                        ? `Cannot remove ${policy.label}`
                      : `Remove ${policy.label}`
                  }
                >
                  <X size={11} strokeWidth={2} />
                </button>
              )}
            </div>
            {!isCollapsed && (
              <div className="px-3 py-2">
                {type === "MeshRenderer" ? (
                  <InspectorEditFieldset locked={!selectedEntityEditable}>
                    <MeshRendererInspector
                      value={data as MeshRendererData}
                      onChange={handleComponentChange as (value: MeshRendererData) => void}
                    />
                  </InspectorEditFieldset>
                ) : type === "ModelRenderer" ? (
                  <InspectorEditFieldset locked={!selectedEntityEditable}>
                    <ModelRendererInspector
                      value={data as ModelRendererData}
                      diagnostics={componentDiagnostics}
                      onChange={handleComponentChange as (value: ModelRendererData) => void}
                    />
                  </InspectorEditFieldset>
                ) : isTransform3D && isTransform3DLike(data) ? (
                  <div className="flex flex-col gap-2">
                    <div className="inline-grid w-fit grid-cols-2 overflow-hidden rounded border border-subtle">
                      {(["local", "world"] as const).map((space) => (
                        <button
                          key={space}
                          type="button"
                          onClick={() => store.setTransformSpace(space)}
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
                    <InspectorEditFieldset locked={!selectedEntityEditable}>
                      <SchemaField
                        value={getTransformInspectorValue({
                          world,
                          hierarchy,
                          entity: selectedEntity,
                          value: data,
                          space: transformSpace,
                        })}
                        schema={schema}
                        onDragStart={() => beginComponentDragEdit(type)}
                        onDragEnd={() => commitComponentDragEdit(type)}
                        onChange={handleTransformInspectorChange}
                      />
                    </InspectorEditFieldset>
                  </div>
                ) : (
                  <InspectorEditFieldset locked={!selectedEntityEditable}>
                    <SchemaField
                      value={data}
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
                  </InspectorEditFieldset>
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

      {componentAddOptionGroups.length > 0 && (
        <div className="px-3 py-2.5">
          <select
            onChange={handleAddComponent}
            value=""
            disabled={!selectedEntityEditable}
            className="w-full cursor-pointer rounded border border-subtle bg-surface px-2 py-1.5 text-body text-secondary outline-none hover:border-border focus:border-focus disabled:cursor-default disabled:opacity-50 disabled:hover:border-subtle"
            title={
              selectedEntityLocked
                ? "Unlock entity to add components"
                : !selectedEntityEditable
                  ? "Entity cannot be edited"
                : undefined
            }
          >
            <option value="" disabled>
              + Add Component...
            </option>
            {componentAddOptionGroups.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
