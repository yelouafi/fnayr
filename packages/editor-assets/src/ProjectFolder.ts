export type { FileNode, FolderNode, TreeNode } from "@fnayr/shared";
import type { TreeNode } from "@fnayr/shared";

function isJsonResponse(res: Response): boolean {
  return (res.headers.get("content-type") ?? "").includes("application/json");
}

async function readJsonResponse<T>(res: Response, label: string): Promise<T> {
  if (!isJsonResponse(res)) {
    throw new Error(`${label} returned non-JSON response`);
  }
  return (await res.json()) as T;
}

export class ProjectFolder {
  private _connected = false;
  private _listeners = new Set<() => void>();
  private _version = 0;

  get isOpen(): boolean {
    return this._connected;
  }

  get name(): string | null {
    return this._connected ? "Server Project" : null;
  }

  get assetRootName(): string | null {
    return this._connected ? "assets" : null;
  }

  async open(): Promise<boolean> {
    try {
      const res = await fetch("/api/health");
      if (!res.ok) {
        this.setConnected(false);
        return false;
      }

      const health = await readJsonResponse<{ status?: unknown }>(
        res,
        "Project health check"
      );
      if (health.status !== "ok") {
        this.setConnected(false);
        return false;
      }

      this.setConnected(true);
      return true;
    } catch {
      this.setConnected(false);
      return false;
    }
  }

  close(): void {
    this.setConnected(false);
  }

  async restore(): Promise<boolean> {
    return this.open();
  }

  async getFile(relativePath: string): Promise<File> {
    if (!this._connected) throw new Error("Not connected to server");
    const res = await fetch(`/api/assets/file/${relativePath}`);
    if (!res.ok) throw new Error(`Failed to get file: ${relativePath}`);
    const blob = await res.blob();
    const name = relativePath.split("/").pop() ?? relativePath;
    return new File([blob], name, { type: blob.type });
  }

  async deleteFile(relativePath: string): Promise<void> {
    if (!this._connected) throw new Error("Not connected to server");
    const res = await fetch(`/api/assets/file/${relativePath}`, { method: "DELETE" });
    if (!res.ok) throw new Error(`Failed to delete file: ${relativePath}`);
    this._notify();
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
    if (!this._connected) throw new Error("Not connected to server");
    const res = await fetch(`/api/assets/file/${relativePath}`, {
      method: "PUT",
      headers: { "Content-Type": mime },
      body: data,
    });
    if (!res.ok) throw new Error(`Failed to write file: ${relativePath}`);
    this._notify();
  }

  async writeTextFile(
    relativePath: string,
    text: string,
    mime = "text/plain"
  ): Promise<void> {
    await this.writeFile(relativePath, text, mime);
  }

  createObjectURL(relativePath: string): string {
    return `/api/assets/file/${relativePath}`;
  }

  async importFile(file: File): Promise<string> {
    if (!this._connected) throw new Error("Not connected to server");
    const formData = new FormData();
    formData.append("file", file);
    const res = await fetch("/api/assets/upload", { method: "POST", body: formData });
    if (!res.ok) throw new Error("Failed to upload file");
    const { path } = await readJsonResponse<{ path?: unknown }>(
      res,
      "Asset upload"
    );
    if (typeof path !== "string") {
      throw new Error("Asset upload returned an invalid path");
    }
    this._notify();
    return path;
  }

  async listTree(): Promise<TreeNode[]> {
    if (!this._connected) return [];
    try {
      const res = await fetch("/api/assets/tree");
      if (!res.ok) return [];
      return await readJsonResponse<TreeNode[]>(res, "Asset tree");
    } catch {
      return [];
    }
  }

  // useSyncExternalStore integration
  subscribe = (cb: () => void): (() => void) => {
    this._listeners.add(cb);
    return () => this._listeners.delete(cb);
  };

  getSnapshot = (): number => {
    return this._version;
  };

  private setConnected(next: boolean): void {
    if (this._connected === next) {
      return;
    }
    this._connected = next;
    this._notify();
  }

  private _notify(): void {
    this._version++;
    for (const cb of this._listeners) cb();
  }
}
