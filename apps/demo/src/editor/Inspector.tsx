import { type ChangeEvent, useState } from "react";
import {
  X,
  ChevronRight,
  ChevronDown,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
} from "lucide-react";
import {
  useAssetDiagnostics,
  useEditor,
  useSelectedEntity,
} from "./useEditor";
import { AssetInspector } from "./AssetInspector";
import { useAssetInspector } from "./AssetInspectorContext";
import { SchemaField } from "./fields/SchemaField";
import { getDefault } from "../engine/schema";
import type { SchemaLike, TaggedUnionSchema } from "../engine/schema";
import type { renderingRegistry } from "../engine/rendering/components";
import type {
  AssetDiagnostic,
  AssetDiagnosticStatus,
} from "./AssetDiagnosticsStore";

type ComponentKey = keyof typeof renderingRegistry;

const assetDiagnosticStatusOrder: Record<AssetDiagnosticStatus, number> = {
  error: 0,
  loading: 1,
  ready: 2,
};

function assetDiagnosticStatusLabel(status: AssetDiagnosticStatus): string {
  switch (status) {
    case "error":
      return "Error";
    case "loading":
      return "Loading";
    case "ready":
      return "Ready";
  }
}

function assetDiagnosticStatusClass(status: AssetDiagnosticStatus): string {
  switch (status) {
    case "error":
      return "text-danger bg-danger-dim border-danger/30";
    case "loading":
      return "text-accent bg-accent-dim border-accent/30";
    case "ready":
      return "text-success bg-success-dim border-success/30";
  }
}

function AssetDiagnosticIcon({
  status,
  size = 11,
}: {
  status: AssetDiagnosticStatus;
  size?: number;
}) {
  if (status === "error") {
    return <AlertTriangle size={size} strokeWidth={2} />;
  }
  if (status === "ready") {
    return <CheckCircle2 size={size} strokeWidth={2} />;
  }
  return <Loader2 size={size} strokeWidth={2} />;
}

function getWorstDiagnosticStatus(
  diagnostics: AssetDiagnostic[]
): AssetDiagnosticStatus | null {
  if (diagnostics.length === 0) {
    return null;
  }
  return diagnostics
    .map((diagnostic) => diagnostic.status)
    .sort(
      (left, right) =>
        assetDiagnosticStatusOrder[left] - assetDiagnosticStatusOrder[right]
    )[0];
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
    <span
      data-testid={`asset-diagnostics-summary-${diagnostics[0]?.componentType}`}
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none normal-case tracking-normal ${assetDiagnosticStatusClass(
        status
      )}`}
      title={`${diagnostics.length} runtime asset${diagnostics.length === 1 ? "" : "s"}`}
    >
      <AssetDiagnosticIcon status={status} />
      {assetDiagnosticStatusLabel(status)}
    </span>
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

export function Inspector() {
  const { world, assetDiagnostics } = useEditor();
  const selectedEntity = useSelectedEntity();
  const { selectedAsset } = useAssetInspector();
  const diagnostics = useAssetDiagnostics(selectedEntity);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const key of Object.keys(world.registry)) {
      if (key !== "Transform3D") initial[key] = true;
    }
    return initial;
  });

  if (selectedAsset) {
    return <AssetInspector />;
  }

  if (selectedEntity === null) {
    return <EmptyInspector label="No selection" />;
  }

  if (!world.isAlive(selectedEntity)) {
    return <EmptyInspector label="Entity not alive" />;
  }

  const allKeys = Object.keys(world.registry) as ComponentKey[];
  const componentTypes = allKeys.filter((type) =>
    world.hasComponent(selectedEntity, type)
  );
  const availableComponents = allKeys.filter(
    (type) => !world.hasComponent(selectedEntity, type)
  );

  function handleAddComponent(e: ChangeEvent<HTMLSelectElement>) {
    const raw = e.target.value;
    if (!raw) return;

    // Format: "ComponentKey" or "ComponentKey::variantName"
    const sepIdx = raw.indexOf("::");
    if (sepIdx === -1) {
      const type = raw as ComponentKey;
      const schema = world.registry[type] as SchemaLike;
      world.setComponent(selectedEntity!, type, getDefault(schema) as never);
    } else {
      const type = raw.slice(0, sepIdx) as ComponentKey;
      const variant = raw.slice(sepIdx + 2);
      const schema = world.registry[type] as unknown as TaggedUnionSchema;
      const variantSchema = schema.variants[variant];
      world.setComponent(selectedEntity!, type, getDefault(variantSchema) as never);
    }
  }

  function handleRemoveComponent(type: ComponentKey) {
    world.removeComponent(selectedEntity!, type);
  }

  return (
    <div>
      {/* Panel header */}
      <div className="px-3 py-2 text-muted font-medium uppercase tracking-widest text-header border-b border-subtle flex items-center gap-2">
        <span>Inspector</span>
        <span className="text-header font-mono text-muted/60 font-normal normal-case tracking-normal">#{selectedEntity}</span>
      </div>

      {componentTypes.map((type) => {
        const schema = world.registry[type] as SchemaLike;
        const data = world.getComponent(selectedEntity, type);
        const isCollapsed = collapsed[type];
        const componentDiagnostics = diagnostics.filter(
          (diagnostic) => diagnostic.componentType === type
        );

        return (
          <div key={type} className="border-b border-subtle">
            {/* Component header */}
            <div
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
                <SchemaField
                  value={data}
                  schema={schema}
                  onChange={(newValue) => {
                    world.setComponent(selectedEntity, type, newValue as never);
                  }}
                />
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
