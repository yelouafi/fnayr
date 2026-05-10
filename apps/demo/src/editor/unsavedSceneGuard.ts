import { useCallback } from "react";
import { useEditor, useSceneDirty } from "./useEditor";

export type UnsavedSceneGuardOptions = {
  isDirty: () => boolean;
  confirm: (message: string) => boolean;
  save: () => Promise<boolean>;
};

export function saveSceneBeforeActionPrompt(actionLabel: string): string {
  return `Save scene changes before ${actionLabel}?`;
}

export function continueWithoutSavingPrompt(actionLabel: string): string {
  return `Continue ${actionLabel} without saving scene changes?`;
}

export async function confirmUnsavedSceneAction(
  actionLabel: string,
  options: UnsavedSceneGuardOptions
): Promise<boolean> {
  if (!options.isDirty()) {
    return true;
  }

  if (options.confirm(saveSceneBeforeActionPrompt(actionLabel))) {
    return options.save();
  }

  return options.confirm(continueWithoutSavingPrompt(actionLabel));
}

export function useSceneSaveActions() {
  const { sceneController, store } = useEditor();
  const sceneDirty = useSceneDirty();

  const saveSceneAs = useCallback(async (): Promise<boolean> => {
    const name = window.prompt("Scene name:", "Untitled Scene");
    if (!name) {
      return false;
    }

    try {
      const scene = await sceneController.saveSceneAs(name);
      return scene !== null;
    } catch (err) {
      console.error("Failed to save scene:", err);
      return false;
    }
  }, [sceneController]);

  const saveScene = useCallback(async (): Promise<boolean> => {
    try {
      const result = await sceneController.saveScene();
      if (result === "needs-name") {
        return saveSceneAs();
      }
      return true;
    } catch (err) {
      console.error("Failed to save scene:", err);
      return false;
    }
  }, [saveSceneAs, sceneController]);

  const confirmSceneAction = useCallback(
    (actionLabel: string): Promise<boolean> =>
      confirmUnsavedSceneAction(actionLabel, {
        isDirty: () => sceneDirty || store.isSceneDirty(),
        confirm: (message) => window.confirm(message),
        save: saveScene,
      }),
    [saveScene, sceneDirty, store]
  );

  return {
    confirmSceneAction,
    saveScene,
    saveSceneAs,
  };
}
