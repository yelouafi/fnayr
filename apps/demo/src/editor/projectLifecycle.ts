import type { ProjectFolder } from "@fnayr/editor-assets";

export type ProjectLifecyclePhase = "idle" | "opening" | "preparing";

export type ProjectLifecycleStep =
  | "idle"
  | "opening-folder"
  | "loading-manifest"
  | "preparing-editor-materials"
  | "opening-last-scene"
  | "ready";

export type ProjectLifecycleState = {
  phase: ProjectLifecyclePhase;
  step: ProjectLifecycleStep;
  lastError: string | null;
  readyVersion: number;
};

export type ProjectLifecycleControllerOptions = {
  projectFolder: ProjectFolder;
  loadAssetManifest: () => Promise<void>;
  prepareEditorMaterials: () => Promise<void>;
  openLastScene: () => Promise<boolean>;
};

export type PrepareOpenProjectOptions = {
  openLastScene?: boolean;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function projectLifecycleStatusLabel(
  state: ProjectLifecycleState
): string | null {
  if (state.lastError) {
    return state.lastError;
  }

  switch (state.step) {
    case "opening-folder":
      return "Opening project folder...";
    case "loading-manifest":
      return "Loading asset manifest...";
    case "preparing-editor-materials":
      return "Preparing editor materials...";
    case "opening-last-scene":
      return "Opening last scene...";
    case "ready":
      return "Project ready";
    default:
      return null;
  }
}

export class ProjectLifecycleController {
  private readonly projectFolder: ProjectFolder;
  private readonly loadAssetManifest: () => Promise<void>;
  private readonly prepareEditorMaterials: () => Promise<void>;
  private readonly openLastScene: () => Promise<boolean>;
  private readonly listeners = new Set<() => void>();
  private phase: ProjectLifecyclePhase = "idle";
  private step: ProjectLifecycleStep = "idle";
  private lastError: string | null = null;
  private readyVersion = 0;
  private version = 0;

  constructor(options: ProjectLifecycleControllerOptions) {
    this.projectFolder = options.projectFolder;
    this.loadAssetManifest = options.loadAssetManifest;
    this.prepareEditorMaterials = options.prepareEditorMaterials;
    this.openLastScene = options.openLastScene;
  }

  subscribe = (callback: () => void): (() => void) => {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  };

  getSnapshot = (): number => {
    return this.version;
  };

  getState(): ProjectLifecycleState {
    return {
      phase: this.phase,
      step: this.step,
      lastError: this.lastError,
      readyVersion: this.readyVersion,
    };
  }

  openProjectFolder = async (): Promise<boolean> => {
    return this.runConnect(() => this.projectFolder.open());
  };

  reconnectProjectFolder = async (): Promise<boolean> => {
    return this.runConnect(() => this.projectFolder.restore());
  };

  closeProjectFolder = (): void => {
    this.projectFolder.close();
    this.setState({ phase: "idle", step: "idle", lastError: null });
  };

  async prepareOpenProject(
    options: PrepareOpenProjectOptions = {}
  ): Promise<boolean> {
    if (!this.projectFolder.isOpen) {
      return false;
    }

    return this.runPrepare(options.openLastScene ?? false);
  }

  dispose(): void {
    this.listeners.clear();
  }

  private async runConnect(
    connect: () => Promise<boolean>
  ): Promise<boolean> {
    this.setState({
      phase: "opening",
      step: "opening-folder",
      lastError: null,
    });
    try {
      const connected = await connect();
      if (!connected) {
        this.setState({ phase: "idle", step: "idle", lastError: null });
        return false;
      }
      return await this.runPrepare(true);
    } catch (error) {
      this.setState({
        phase: "idle",
        step: "opening-folder",
        lastError: errorMessage(error),
      });
      return false;
    }
  }

  private async runPrepare(openLastScene: boolean): Promise<boolean> {
    try {
      this.setState({
        phase: "preparing",
        step: "loading-manifest",
        lastError: null,
      });
      await this.loadAssetManifest();

      this.setState({
        phase: "preparing",
        step: "preparing-editor-materials",
        lastError: null,
      });
      await this.prepareEditorMaterials();

      if (openLastScene) {
        this.setState({
          phase: "preparing",
          step: "opening-last-scene",
          lastError: null,
        });
        await this.openLastScene();
      }

      this.setState(
        { phase: "idle", step: "ready", lastError: null },
        { bumpReadyVersion: true }
      );
      return true;
    } catch (error) {
      this.setState({
        phase: "idle",
        step: this.step,
        lastError: errorMessage(error),
      });
      return false;
    }
  }

  private setState(
    state: Omit<ProjectLifecycleState, "readyVersion">,
    options: { bumpReadyVersion?: boolean } = {}
  ): void {
    const readyVersion = options.bumpReadyVersion
      ? this.readyVersion + 1
      : this.readyVersion;
    if (
      this.phase === state.phase &&
      this.step === state.step &&
      this.lastError === state.lastError &&
      this.readyVersion === readyVersion
    ) {
      return;
    }

    this.phase = state.phase;
    this.step = state.step;
    this.lastError = state.lastError;
    this.readyVersion = readyVersion;
    this.version++;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
