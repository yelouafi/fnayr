import type { AssetManifestEntry } from "@fnayr/assets";
import type { AssetManifestStore } from "./AssetManifestStore";
import { inferAssetType } from "./assetTypeDetection";
import type { GltfSubAsset } from "./gltfManifestIndex";
import { indexGltfFile } from "./gltfManifestIndex";

function isGltfMeshSubAsset(value: unknown): value is GltfSubAsset {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    (value as { kind?: unknown }).kind === "mesh" &&
    typeof (value as { id?: unknown }).id === "string" &&
    typeof (value as { label?: unknown }).label === "string"
  );
}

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
  let meshSubAssets: GltfSubAsset[] = [];
  if (type === "glb") {
    try {
      const gltf = await indexGltfFile(file);
      if (gltf) {
        meta = { gltf };
        meshSubAssets = gltf.subAssets.filter(isGltfMeshSubAsset);
      }
    } catch (error) {
      console.warn("Failed to index glTF asset:", file.name, error);
    }
  }

  const entry = assetManifestStore.upsertImportedAsset({
    uri: relativePath,
    type,
    meta,
  });

  for (const mesh of meshSubAssets) {
    assetManifestStore.upsertImportedAsset({
      uri: `${relativePath}#${mesh.id}`,
      type: "mesh",
      sub: mesh.id,
      label: mesh.label,
      meta: {
        source: {
          type: "glb",
          uri: relativePath,
          sub: mesh.id,
        },
      },
    });
  }

  return entry;
}
