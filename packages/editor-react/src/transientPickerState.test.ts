import { describe, expect, it } from "vitest";
import {
  closeTransientPickerState,
  closedTransientPickerState,
  openTransientPickerState,
  setTransientPickerQuery,
} from "./transientPickerState";

describe("transient picker state", () => {
  it("resets query when opening and closing local pickers", () => {
    expect(closedTransientPickerState).toEqual({ open: false, query: "" });
    expect(openTransientPickerState()).toEqual({ open: true, query: "" });
    expect(closeTransientPickerState()).toEqual({ open: false, query: "" });
  });

  it("updates only the query for an existing local picker state", () => {
    expect(
      setTransientPickerQuery({ open: true, query: "old" }, "robot")
    ).toEqual({
      open: true,
      query: "robot",
    });
  });
});
