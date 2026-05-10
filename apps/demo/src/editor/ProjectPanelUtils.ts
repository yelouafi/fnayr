import type { EditorSceneSummary } from "@fnayr/editor-core";
import type { TreeNode } from "@fnayr/editor-assets";

export function countAssetTreeFiles(nodes: readonly TreeNode[]): number {
  return nodes.reduce((total, node) => {
    if (node.kind === "file") {
      return total + 1;
    }
    return total + countAssetTreeFiles(node.children);
  }, 0);
}

export function defaultExpandedAssetPaths(
  nodes: readonly TreeNode[],
  maxDepth = 1
): Set<string> {
  const expanded = new Set<string>();

  function visit(items: readonly TreeNode[], depth: number): void {
    if (depth > maxDepth) {
      return;
    }

    for (const item of items) {
      if (item.kind !== "directory") {
        continue;
      }
      expanded.add(item.path);
      visit(item.children, depth + 1);
    }
  }

  visit(nodes, 1);
  return expanded;
}

export function nextDuplicateSceneName(
  name: string,
  scenes: readonly EditorSceneSummary[]
): string {
  const base = `${name.trim() || "Scene"} Copy`;
  const existing = new Set(scenes.map((scene) => scene.name));
  if (!existing.has(base)) {
    return base;
  }

  let suffix = 2;
  while (existing.has(`${base} ${suffix}`)) {
    suffix += 1;
  }
  return `${base} ${suffix}`;
}
