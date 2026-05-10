import { describe, expect, it } from "vitest";
import type { EditorSceneSummary } from "@fnayr/editor-core";
import type { TreeNode } from "@fnayr/editor-assets";
import {
  countAssetTreeFiles,
  defaultExpandedAssetPaths,
  nextDuplicateSceneName,
} from "./ProjectPanelUtils";

describe("ProjectPanel helpers", () => {
  it("counts files across nested asset folders", () => {
    const tree: TreeNode[] = [
      {
        kind: "directory",
        name: "models",
        path: "assets/models",
        children: [
          { kind: "file", name: "robot.glb", path: "assets/models/robot.glb" },
          {
            kind: "directory",
            name: "props",
            path: "assets/models/props",
            children: [
              {
                kind: "file",
                name: "crate.glb",
                path: "assets/models/props/crate.glb",
              },
            ],
          },
        ],
      },
      { kind: "file", name: "readme.txt", path: "assets/readme.txt" },
    ];

    expect(countAssetTreeFiles(tree)).toBe(3);
  });

  it("expands top-level asset folders by default", () => {
    const tree: TreeNode[] = [
      {
        kind: "directory",
        name: "models",
        path: "assets/models",
        children: [
          {
            kind: "directory",
            name: "props",
            path: "assets/models/props",
            children: [],
          },
        ],
      },
    ];

    expect(Array.from(defaultExpandedAssetPaths(tree))).toEqual([
      "assets/models",
    ]);
  });

  it("generates duplicate scene names without colliding", () => {
    const scenes: EditorSceneSummary[] = [
      { id: "one", name: "Level" },
      { id: "two", name: "Level Copy" },
      { id: "three", name: "Level Copy 2" },
    ];

    expect(nextDuplicateSceneName("Level", scenes)).toBe("Level Copy 3");
  });
});
