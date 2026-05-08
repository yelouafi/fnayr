import {
  cloneStandardMaterialData,
  type MaterialAsset,
  type StandardMaterialData,
} from "@fnayr/three-engine";
import type { TreeNode } from "./ProjectFolder";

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
