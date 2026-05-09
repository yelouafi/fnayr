import { describe, expect, it } from "vitest";
import {
  snapNumberForOption,
  snapValueForMode,
  toolbarButtonClassName,
  toolbarSnapOptions,
  toolbarTransformModes,
} from "./EditorToolbar";

describe("EditorToolbar helpers", () => {
  it("defines the expected transform mode controls in shortcut order", () => {
    expect(
      toolbarTransformModes.map((option) => [
        option.mode,
        option.title,
        option.shortcut,
      ])
    ).toEqual([
      ["translate", "Translate", "W"],
      ["rotate", "Rotate", "E"],
      ["scale", "Scale", "R"],
    ]);
  });

  it("maps snap state values to select values and labels per transform mode", () => {
    expect(snapValueForMode("translate", null)).toBe("off");
    expect(snapValueForMode("translate", 0.5)).toBe("0.5");
    expect(snapValueForMode("rotate", 15)).toBe("15");
    expect(snapValueForMode("scale", 0.25)).toBe("0.25");
    expect(toolbarSnapOptions.rotate.map((option) => option.label)).toEqual([
      "Snap off",
      "5deg",
      "15deg",
      "45deg",
    ]);
  });

  it("maps select values back to numeric snap values and treats invalid values as off", () => {
    expect(snapNumberForOption("translate", "1")).toBe(1);
    expect(snapNumberForOption("rotate", "45")).toBe(45);
    expect(snapNumberForOption("scale", "0.1")).toBe(0.1);
    expect(snapNumberForOption("scale", "off")).toBeNull();
    expect(snapNumberForOption("scale", "999")).toBeNull();
  });

  it("only applies active styling when the toolbar button is active", () => {
    expect(toolbarButtonClassName(false)).not.toContain("bg-accent-dim");
    expect(toolbarButtonClassName(true)).toContain("bg-accent-dim");
    expect(toolbarButtonClassName(true)).toContain("ring-accent");
  });
});
