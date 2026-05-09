import { describe, expect, it } from "vitest";
import {
  getEditorActionShortcut,
  getUndoRedoShortcut,
} from "./editorShortcuts";

function undoRedoShortcut(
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

function actionShortcut(
  overrides: Partial<Parameters<typeof getEditorActionShortcut>[0]>,
) {
  return getEditorActionShortcut({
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
    expect(undoRedoShortcut({ ctrlKey: true, key: "z" })).toBe("undo");
    expect(undoRedoShortcut({ metaKey: true, key: "Z" })).toBe("undo");
  });

  it("recognizes platform redo shortcuts", () => {
    expect(
      undoRedoShortcut({ ctrlKey: true, key: "z", shiftKey: true }),
    ).toBe("redo");
    expect(undoRedoShortcut({ metaKey: true, key: "Z", shiftKey: true })).toBe(
      "redo",
    );
    expect(undoRedoShortcut({ ctrlKey: true, key: "y" })).toBe("redo");
  });

  it("ignores non-command chords", () => {
    expect(undoRedoShortcut({ key: "z" })).toBeNull();
    expect(
      undoRedoShortcut({ ctrlKey: true, altKey: true, key: "z" }),
    ).toBeNull();
    expect(
      undoRedoShortcut({ ctrlKey: true, shiftKey: true, key: "y" }),
    ).toBeNull();
  });
});

describe("getEditorActionShortcut", () => {
  it("recognizes entity selection command chords", () => {
    expect(actionShortcut({ ctrlKey: true, key: "c" })).toBe("copy");
    expect(actionShortcut({ metaKey: true, key: "V" })).toBe("paste");
    expect(actionShortcut({ ctrlKey: true, key: "d" })).toBe("duplicate");
  });

  it("recognizes unmodified delete keys", () => {
    expect(actionShortcut({ key: "Delete" })).toBe("delete");
    expect(actionShortcut({ key: "Backspace" })).toBe("delete");
  });

  it("keeps bare gizmo keys free", () => {
    expect(actionShortcut({ key: "d" })).toBeNull();
    expect(actionShortcut({ key: "w" })).toBeNull();
    expect(actionShortcut({ key: "e" })).toBeNull();
    expect(actionShortcut({ key: "r" })).toBeNull();
    expect(actionShortcut({ key: "f" })).toBeNull();
  });

  it("ignores modified chords that would collide with tool gestures", () => {
    expect(actionShortcut({ altKey: true, ctrlKey: true, key: "c" })).toBeNull();
    expect(
      actionShortcut({ ctrlKey: true, shiftKey: true, key: "d" }),
    ).toBeNull();
    expect(actionShortcut({ shiftKey: true, key: "Delete" })).toBeNull();
  });
});
