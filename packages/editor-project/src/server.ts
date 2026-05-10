import { ProjectSceneError } from "./types";
import type {
  ProjectSceneStore,
  ProjectSceneSummary,
  ProjectStorage,
  ProjectMetadata,
  ProjectStatus,
  SavedScenePayload,
  TreeNode,
} from "./types";

type FetchLike = typeof fetch;

export type ServerProjectStorageOptions = {
  fetchImpl?: FetchLike;
  baseUrl?: string;
  name?: string;
  assetRootName?: string;
};

function isJsonResponse(res: Response): boolean {
  return (res.headers.get("content-type") ?? "").includes("application/json");
}

async function readJsonResponse<T>(res: Response, label: string): Promise<T> {
  if (!isJsonResponse(res)) {
    throw new Error(`${label} returned non-JSON response`);
  }
  return (await res.json()) as T;
}

function isSceneSummary(value: unknown): value is ProjectSceneSummary {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return typeof record.id === "string" && typeof record.name === "string";
}

function isScenePayload(value: unknown): value is SavedScenePayload {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.name === "string" &&
    "data" in record
  );
}

class ServerProjectSceneStore implements ProjectSceneStore {
  constructor(
    private readonly fetchImpl: FetchLike,
    private readonly baseUrl: string
  ) {}

  async listScenes(): Promise<ProjectSceneSummary[]> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/scenes`);
    if (!res.ok) {
      throw new Error("Failed to fetch scene list");
    }

    const json = await readJsonResponse<unknown>(res, "Scene list");
    if (!Array.isArray(json)) {
      throw new Error("Scene list returned an invalid payload");
    }
    return json.filter(isSceneSummary);
  }

  async loadScene(id: string): Promise<SavedScenePayload> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/scenes/${id}`);
    if (res.status === 404) {
      throw new ProjectSceneError("not-found", `Scene not found: ${id}`, id);
    }
    if (!res.ok) {
      throw new Error("Failed to load scene");
    }

    const json = await readJsonResponse<unknown>(res, "Scene");
    if (!isScenePayload(json)) {
      throw new ProjectSceneError(
        "invalid",
        `Scene returned an invalid payload: ${id}`,
        id
      );
    }
    return json;
  }

  async createScene(name: string, data: unknown): Promise<SavedScenePayload> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/scenes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, data }),
    });
    if (!res.ok) {
      throw new Error("Failed to create scene");
    }

    const json = await readJsonResponse<unknown>(res, "Created scene");
    if (!isScenePayload(json)) {
      throw new Error("Created scene returned an invalid payload");
    }
    return json;
  }

  async updateScene(
    id: string,
    name: string,
    data: unknown
  ): Promise<SavedScenePayload> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/scenes/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, data }),
    });
    if (!res.ok) {
      throw new Error("Failed to update scene");
    }

    const json = await readJsonResponse<unknown>(res, "Updated scene");
    if (!isScenePayload(json)) {
      throw new Error("Updated scene returned an invalid payload");
    }
    return json;
  }

  async deleteScene(id: string): Promise<void> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/scenes/${id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      throw new Error("Failed to delete scene");
    }
  }
}

export class ServerProjectStorage implements ProjectStorage {
  readonly scenes: ProjectSceneStore;
  private readonly fetchImpl: FetchLike;
  private readonly baseUrl: string;
  private readonly projectName: string;
  private readonly projectAssetRootName: string;
  private connected = false;
  private connectionStatus: ProjectStatus = "closed";
  private errorMessage: string | null = null;
  private listeners = new Set<() => void>();
  private version = 0;

  constructor(options: ServerProjectStorageOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch.bind(globalThis);
    this.baseUrl = options.baseUrl ?? "";
    this.projectName = options.name ?? "Server Project";
    this.projectAssetRootName = options.assetRootName ?? "assets";
    this.scenes = new ServerProjectSceneStore(this.fetchImpl, this.baseUrl);
  }

  get isOpen(): boolean {
    return this.connected;
  }

  get name(): string | null {
    return this.connected ? this.projectName : null;
  }

  get assetRootName(): string | null {
    return this.connected ? this.projectAssetRootName : null;
  }

  get status(): ProjectStatus {
    return this.connectionStatus;
  }

  get lastError(): string | null {
    return this.errorMessage;
  }

  get metadata(): ProjectMetadata | null {
    return null;
  }

  async open(): Promise<boolean> {
    this.setStatus("opening");
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/api/health`);
      if (!res.ok) {
        this.setConnected(false, "error", "Project health check failed");
        return false;
      }

      const health = await readJsonResponse<{ status?: unknown }>(
        res,
        "Project health check"
      );
      if (health.status !== "ok") {
        this.setConnected(false, "error", "Project health check failed");
        return false;
      }

      this.setConnected(true, "open");
      return true;
    } catch (error) {
      this.setConnected(
        false,
        "error",
        error instanceof Error ? error.message : String(error)
      );
      return false;
    }
  }

  close(): void {
    this.setConnected(false, "closed");
  }

  async restore(): Promise<boolean> {
    return this.open();
  }

  async getFile(relativePath: string): Promise<File> {
    if (!this.connected) throw new Error("Not connected to server");
    const res = await this.fetchImpl(
      `${this.baseUrl}/api/assets/file/${relativePath}`
    );
    if (!res.ok) throw new Error(`Failed to get file: ${relativePath}`);
    const blob = await res.blob();
    const name = relativePath.split("/").pop() ?? relativePath;
    return new File([blob], name, { type: blob.type });
  }

  async deleteFile(relativePath: string): Promise<void> {
    if (!this.connected) throw new Error("Not connected to server");
    const res = await this.fetchImpl(
      `${this.baseUrl}/api/assets/file/${relativePath}`,
      {
        method: "DELETE",
      }
    );
    if (!res.ok) throw new Error(`Failed to delete file: ${relativePath}`);
    this.notify();
  }

  async renameFile(fromPath: string, toPath: string): Promise<void> {
    const file = await this.getFile(fromPath);
    await this.writeFile(toPath, file, file.type || "application/octet-stream");
    await this.deleteFile(fromPath);
  }

  async writeFile(
    relativePath: string,
    data: BodyInit,
    mime = "application/octet-stream"
  ): Promise<void> {
    if (!this.connected) throw new Error("Not connected to server");
    const res = await this.fetchImpl(
      `${this.baseUrl}/api/assets/file/${relativePath}`,
      {
        method: "PUT",
        headers: { "Content-Type": mime },
        body: data,
      }
    );
    if (!res.ok) throw new Error(`Failed to write file: ${relativePath}`);
    this.notify();
  }

  async writeTextFile(
    relativePath: string,
    text: string,
    mime = "text/plain"
  ): Promise<void> {
    await this.writeFile(relativePath, text, mime);
  }

  createObjectURL(relativePath: string): string {
    return `${this.baseUrl}/api/assets/file/${relativePath}`;
  }

  async importFile(file: File): Promise<string> {
    if (!this.connected) throw new Error("Not connected to server");
    const formData = new FormData();
    formData.append("file", file);
    const res = await this.fetchImpl(`${this.baseUrl}/api/assets/upload`, {
      method: "POST",
      body: formData,
    });
    if (!res.ok) throw new Error("Failed to upload file");
    const { path } = await readJsonResponse<{ path?: unknown }>(
      res,
      "Asset upload"
    );
    if (typeof path !== "string") {
      throw new Error("Asset upload returned an invalid path");
    }
    this.notify();
    return path;
  }

  async listTree(): Promise<TreeNode[]> {
    if (!this.connected) return [];
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/api/assets/tree`);
      if (!res.ok) return [];
      return await readJsonResponse<TreeNode[]>(res, "Asset tree");
    } catch {
      return [];
    }
  }

  subscribe = (callback: () => void): (() => void) => {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  };

  getSnapshot = (): number => {
    return this.version;
  };

  private setConnected(
    next: boolean,
    status: ProjectStatus,
    error: string | null = null
  ): void {
    if (
      this.connected === next &&
      this.connectionStatus === status &&
      this.errorMessage === error
    ) {
      return;
    }
    this.connected = next;
    this.connectionStatus = status;
    this.errorMessage = error;
    this.notify();
  }

  private setStatus(status: ProjectStatus, error: string | null = null): void {
    if (this.connectionStatus === status && this.errorMessage === error) {
      return;
    }
    this.connectionStatus = status;
    this.errorMessage = error;
    this.notify();
  }

  private notify(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }
}
