import type { AssetManifestEntry } from "../engine/assets";
import type { AssetManifestStore } from "./AssetManifestStore";
import { inferAssetType } from "./assetTypeDetection";
import { indexGltfFile } from "./gltfManifestIndex";

export async function upsertImportedFileAsset(
  assetManifestStore: AssetManifestStore,
  relativePath: string,
  file: File,
  fallbackType?: string | null
): Promise<AssetManifestEntry | undefined> {
  const type = inferAssetType(relativePath) ?? inferAssetType(file.name) ?? fallbackType;
  if (!type) {
    return undefined;
  }

  let meta: Record<string, unknown> | undefined;
  if (type === "glb") {
    try {
      const gltf = await indexGltfFile(file);
      if (gltf) {
        meta = { gltf };
      }
    } catch (error) {
      console.warn("Failed to index glTF asset:", file.name, error);
    }
  }

  return assetManifestStore.upsertImportedAsset({
    uri: relativePath,
    type,
    meta,
  });
}
