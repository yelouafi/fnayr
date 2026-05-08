import {
  cloneStandardMaterialData,
  type MaterialAsset,
  type StandardMaterialData,
  stringifyMaterialAsset,
} from "@fnayr/three-engine";
import type { AssetManifestStore } from "./AssetManifestStore";
import type { TreeNode } from "./ProjectFolder";
import type { ProjectFolder } from "./ProjectFolder";

export function slugifyMaterialName(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "material";
}

export function collectFilePaths(
  nodes: TreeNode[],
  paths = new Set<string>()
): Set<string> {
  for (const node of nodes) {
    if (node.kind === "file") {
      paths.add(node.path);
    } else {
      collectFilePaths(node.children, paths);
    }
  }
  return paths;
}

export function uniqueMaterialPath(name: string, tree: TreeNode[]): string {
  const existing = collectFilePaths(tree);
  const base = slugifyMaterialName(name);
  let path = `materials/${base}.material.json`;
  let suffix = 2;
  while (existing.has(path)) {
    path = `materials/${base}-${suffix}.material.json`;
    suffix++;
  }
  return path;
}

export function materialAssetFromStandardMaterial(
  material: StandardMaterialData
): MaterialAsset {
  return {
    material: cloneStandardMaterialData(material),
  };
}

export type CreateMaterialAssetFileOptions = {
  name: string;
  material: StandardMaterialData;
  tree?: TreeNode[];
  meta?: Record<string, unknown>;
};

export type CreatedMaterialAssetFile = {
  path: string;
  stableUri: string;
  text: string;
};

export async function createMaterialAssetFile(
  projectFolder: ProjectFolder,
  assetManifestStore: AssetManifestStore,
  options: CreateMaterialAssetFileOptions
): Promise<CreatedMaterialAssetFile> {
  const tree = options.tree ?? (await projectFolder.listTree());
  const path = uniqueMaterialPath(options.name, tree);
  const asset = materialAssetFromStandardMaterial(options.material);
  const text = stringifyMaterialAsset(asset);
  await projectFolder.writeTextFile(path, text, "application/json");
  const entry = assetManifestStore.upsertImportedAsset({
    uri: path,
    type: "material",
    label: options.name.trim() || undefined,
    meta: options.meta,
  });
  await assetManifestStore.save();
  return {
    path,
    stableUri: assetManifestStore.stableUriForEntry(entry),
    text,
  };
}
