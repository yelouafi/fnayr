export type UndoRedoShortcut = "undo" | "redo";
export type EditorActionShortcut =
  | UndoRedoShortcut
  | "copy"
  | "delete"
  | "duplicate"
  | "paste";

type KeyboardShortcutEvent = Pick<
  KeyboardEvent,
  "altKey" | "ctrlKey" | "key" | "metaKey" | "shiftKey"
>;

export function getUndoRedoShortcut(
  event: KeyboardShortcutEvent,
): UndoRedoShortcut | null {
  if (event.altKey || !(event.metaKey || event.ctrlKey)) {
    return null;
  }

  const key = event.key.toLowerCase();
  if (key === "z") {
    return event.shiftKey ? "redo" : "undo";
  }
  if (key === "y" && !event.shiftKey) {
    return "redo";
  }
  return null;
}

export function getEditorActionShortcut(
  event: KeyboardShortcutEvent,
): EditorActionShortcut | null {
  if (event.altKey) {
    return null;
  }

  const hasPlatformModifier = event.metaKey || event.ctrlKey;
  const key = event.key.toLowerCase();

  if (hasPlatformModifier) {
    if (key === "z") {
      return event.shiftKey ? "redo" : "undo";
    }
    if (key === "y" && !event.shiftKey) {
      return "redo";
    }
    if (event.shiftKey) {
      return null;
    }
    if (key === "c") {
      return "copy";
    }
    if (key === "v") {
      return "paste";
    }
    if (key === "d") {
      return "duplicate";
    }
    return null;
  }

  if (!event.shiftKey && (key === "delete" || key === "backspace")) {
    return "delete";
  }

  return null;
}
