import { describe, expect, it } from "vitest";
import { getUndoRedoShortcut } from "./editorShortcuts";

function shortcut(
  overrides: Partial<Parameters<typeof getUndoRedoShortcut>[0]>,
) {
  return getUndoRedoShortcut({
    altKey: false,
    ctrlKey: false,
    key: "",
    metaKey: false,
    shiftKey: false,
    ...overrides,
  });
}

describe("getUndoRedoShortcut", () => {
  it("recognizes platform undo shortcuts", () => {
    expect(shortcut({ ctrlKey: true, key: "z" })).toBe("undo");
    expect(shortcut({ metaKey: true, key: "Z" })).toBe("undo");
  });

  it("recognizes platform redo shortcuts", () => {
    expect(shortcut({ ctrlKey: true, key: "z", shiftKey: true })).toBe(
      "redo",
    );
    expect(shortcut({ metaKey: true, key: "Z", shiftKey: true })).toBe(
      "redo",
    );
    expect(shortcut({ ctrlKey: true, key: "y" })).toBe("redo");
  });

  it("ignores non-command chords", () => {
    expect(shortcut({ key: "z" })).toBeNull();
    expect(shortcut({ ctrlKey: true, altKey: true, key: "z" })).toBeNull();
    expect(shortcut({ ctrlKey: true, shiftKey: true, key: "y" })).toBeNull();
  });
});
