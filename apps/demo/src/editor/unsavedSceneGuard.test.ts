import { describe, expect, it, vi } from "vitest";
import {
  confirmUnsavedSceneAction,
  continueWithoutSavingPrompt,
  saveSceneBeforeActionPrompt,
} from "./unsavedSceneGuard";

describe("confirmUnsavedSceneAction", () => {
  it("continues without prompting when the scene is clean", async () => {
    const confirm = vi.fn();
    const save = vi.fn();

    await expect(
      confirmUnsavedSceneAction("opening another scene", {
        isDirty: () => false,
        confirm,
        save,
      })
    ).resolves.toBe(true);

    expect(confirm).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("saves dirty scenes when the user chooses to save", async () => {
    const confirm = vi.fn(() => true);
    const save = vi.fn(async () => true);

    await expect(
      confirmUnsavedSceneAction("opening another scene", {
        isDirty: () => true,
        confirm,
        save,
      })
    ).resolves.toBe(true);

    expect(confirm).toHaveBeenCalledWith(
      saveSceneBeforeActionPrompt("opening another scene")
    );
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledOnce();
  });

  it("continues dirty actions only after explicit discard confirmation", async () => {
    const confirm = vi.fn((message: string) =>
      message === continueWithoutSavingPrompt("closing the project folder")
    );

    await expect(
      confirmUnsavedSceneAction("closing the project folder", {
        isDirty: () => true,
        confirm,
        save: vi.fn(),
      })
    ).resolves.toBe(true);

    expect(confirm).toHaveBeenNthCalledWith(
      1,
      saveSceneBeforeActionPrompt("closing the project folder")
    );
    expect(confirm).toHaveBeenNthCalledWith(
      2,
      continueWithoutSavingPrompt("closing the project folder")
    );
  });

  it("cancels dirty actions when saving is declined and discard is not confirmed", async () => {
    await expect(
      confirmUnsavedSceneAction("opening a project folder", {
        isDirty: () => true,
        confirm: vi.fn(() => false),
        save: vi.fn(),
      })
    ).resolves.toBe(false);
  });

  it("cancels dirty actions when the requested save does not complete", async () => {
    await expect(
      confirmUnsavedSceneAction("opening another scene", {
        isDirty: () => true,
        confirm: vi.fn(() => true),
        save: vi.fn(async () => false),
      })
    ).resolves.toBe(false);
  });
});
