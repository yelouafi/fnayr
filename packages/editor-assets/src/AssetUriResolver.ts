import type { ProjectFolder } from "./ProjectFolder";
import type { ProjectObjectUrl } from "@fnayr/editor-project";

export class AssetUriResolver {
  constructor(private _projectFolder: ProjectFolder) {}

  isRelativePath(uri: string): boolean {
    if (!uri) return false;
    return (
      !uri.startsWith("http://") &&
      !uri.startsWith("https://") &&
      !uri.startsWith("blob:") &&
      !uri.startsWith("data:") &&
      !uri.startsWith("asset:") &&
      !uri.startsWith("/api/")
    );
  }

  resolve(uri: string): ProjectObjectUrl {
    if (!uri) return uri;
    if (!this.isRelativePath(uri)) return uri;
    if (!this._projectFolder.isOpen) return uri;
    return this._projectFolder.createObjectURL(uri);
  }

  release(uri: string): void {
    if (!this.isRelativePath(uri)) return;
    this._projectFolder.revokeObjectURL?.(uri);
  }

  dispose(): void {
    this._projectFolder.revokeObjectURLs?.();
  }
}
