import {
  MeshRenderer,
  type MaterialGraphData,
  type MeshRendererData,
} from "@fnayr/three-engine";
import type { SchemaLike } from "@fnayr/ecs";
import {
  defaultMaterialGraph,
  MaterialSlotEditor,
} from "./MaterialSlotEditor";
import { getEditorMaterialGraph } from "@fnayr/editor-assets";
import { SchemaField } from "./fields/SchemaField";
import {
  useAssetManifestStore,
  useProjectFolder,
} from "./EditorReactContext";

type Props = {
  value: MeshRendererData;
  onChange: (value: MeshRendererData) => void;
};

const geometrySchema = MeshRenderer.properties.geometry as SchemaLike;

export function MeshRendererInspector({ value, onChange }: Props) {
  const projectFolder = useProjectFolder();
  const assetManifestStore = useAssetManifestStore();

  function setShadowFlag(
    key: "castShadow" | "receiveShadow",
    nextValue: boolean
  ) {
    onChange({
      ...value,
      [key]: nextValue,
    });
  }

  function setMaterial(material: MaterialGraphData | undefined): void {
    onChange({
      ...value,
      material:
        material ??
        (projectFolder.isOpen
          ? getEditorMaterialGraph(assetManifestStore, "default", true)
          : defaultMaterialGraph()),
    });
  }

  return (
    <div data-testid="mesh-renderer-inspector" className="flex flex-col gap-2">
      <div data-schema-field="geometry">
        <div className="text-muted text-label mb-0.5 font-medium">geometry</div>
        <SchemaField
          value={value.geometry}
          schema={geometrySchema}
          onChange={(geometry) =>
            onChange({
              ...value,
              geometry: geometry as MeshRendererData["geometry"],
            })
          }
        />
      </div>

      <div data-schema-field="material">
        <div className="text-muted text-label mb-0.5 font-medium">material</div>
        <MaterialSlotEditor
          testId="mesh-renderer-material-slot"
          label="material"
          value={value.material}
          onChange={setMaterial}
          canDisable={false}
          emptyLabel="Default material"
          summaryTestId="mesh-renderer-material-summary"
          dropzoneTestId="mesh-renderer-material-dropzone"
        />
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <label className="flex cursor-pointer items-center gap-2 rounded border border-subtle bg-surface/40 px-2 py-1.5 text-body text-secondary">
          <input
            data-testid="mesh-renderer-cast-shadow"
            type="checkbox"
            checked={value.castShadow ?? false}
            onChange={(event) =>
              setShadowFlag("castShadow", event.target.checked)
            }
            className="accent-accent"
          />
          <span>cast shadow</span>
        </label>
        <label className="flex cursor-pointer items-center gap-2 rounded border border-subtle bg-surface/40 px-2 py-1.5 text-body text-secondary">
          <input
            data-testid="mesh-renderer-receive-shadow"
            type="checkbox"
            checked={value.receiveShadow ?? false}
            onChange={(event) =>
              setShadowFlag("receiveShadow", event.target.checked)
            }
            className="accent-accent"
          />
          <span>receive shadow</span>
        </label>
      </div>
    </div>
  );
}
