import type { ProjectFolder } from "@fnayr/editor-assets";

export type ProjectLifecyclePhase = "idle" | "opening" | "preparing";

export type ProjectLifecycleState = {
  phase: ProjectLifecyclePhase;
  lastError: string | null;
};

export type ProjectLifecycleControllerOptions = {
  projectFolder: ProjectFolder;
  prepareProject: () => Promise<void>;
  openLastScene: () => Promise<boolean>;
};

export type PrepareOpenProjectOptions = {
  openLastScene?: boolean;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class ProjectLifecycleController {
  private readonly projectFolder: ProjectFolder;
  private readonly prepareProject: () => Promise<void>;
  private readonly openLastScene: () => Promise<boolean>;
  private readonly listeners = new Set<() => void>();
  private phase: ProjectLifecyclePhase = "idle";
  private lastError: string | null = null;
  private version = 0;

  constructor(options: ProjectLifecycleControllerOptions) {
    this.projectFolder = options.projectFolder;
    this.prepareProject = options.prepareProject;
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
      lastError: this.lastError,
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
    this.setState({ phase: "idle", lastError: null });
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
    this.setState({ phase: "opening", lastError: null });
    try {
      const connected = await connect();
      if (!connected) {
        this.setState({ phase: "idle", lastError: null });
        return false;
      }
      return await this.runPrepare(true);
    } catch (error) {
      this.setState({ phase: "idle", lastError: errorMessage(error) });
      return false;
    }
  }

  private async runPrepare(openLastScene: boolean): Promise<boolean> {
    this.setState({ phase: "preparing", lastError: null });
    try {
      await this.prepareProject();
      if (openLastScene) {
        await this.openLastScene();
      }
      this.setState({ phase: "idle", lastError: null });
      return true;
    } catch (error) {
      this.setState({ phase: "idle", lastError: errorMessage(error) });
      return false;
    }
  }

  private setState(state: ProjectLifecycleState): void {
    if (this.phase === state.phase && this.lastError === state.lastError) {
      return;
    }

    this.phase = state.phase;
    this.lastError = state.lastError;
    this.version++;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
