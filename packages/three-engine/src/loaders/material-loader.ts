import {
  defineSchema,
  materialize,
  s,
} from "@fnayr/ecs";
import type { AssetLoader } from "@fnayr/assets";
import { StandardMaterial } from "../components";
import type { MaterialAsset } from "../materials";

type MaterialAssetResponse = {
  ok: boolean;
  status: number;
  statusText: string;
  json(): Promise<unknown>;
};

export type MaterialAssetFetch = (
  uri: string,
  options?: Record<string, unknown>
) => Promise<MaterialAssetResponse>;

const MaterialAssetSchema = defineSchema(
  s.object({
    material: { ...StandardMaterial, required: true },
  })
);

const defaultFetch: MaterialAssetFetch = (uri) => fetch(uri);

export class MaterialAssetLoader implements AssetLoader<MaterialAsset> {
  private readonly fetchAsset: MaterialAssetFetch;

  constructor(fetchAsset: MaterialAssetFetch = defaultFetch) {
    this.fetchAsset = fetchAsset;
  }

  async load(
    uri: string,
    options?: Record<string, unknown>
  ): Promise<MaterialAsset> {
    const response = await this.fetchAsset(uri, options);
    if (!response.ok) {
      throw new Error(
        `Failed to load material asset "${uri}": ${response.status} ${response.statusText}`
      );
    }

    const raw = await response.json();
    const result = materialize(MaterialAssetSchema, raw);
    if (result.issues.length > 0) {
      const issues = result.issues
        .map((issue) => `${issue.path}: ${issue.message}`)
        .join("; ");
      throw new Error(`Invalid material asset "${uri}": ${issues}`);
    }

    return result.value;
  }

  dispose(_asset: MaterialAsset): void {
    // Material assets are serializable data. Runtime Three materials are owned
    // by the render projection and disposed there.
  }
}
