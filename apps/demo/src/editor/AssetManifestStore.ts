import type {
  AssetGraphPreloadOptions,
  AssetGraphPreloadResult,
  AssetManifest,
  AssetManifestEntry,
  AssetManifestIssue,
} from "../engine/assets";
import {
  AssetManager,
  createManifestUriResolver,
  parseAssetManifest,
  preloadAssetGraph,
} from "../engine/assets";
import type { AssetUriResolver } from "./AssetUriResolver";
import type { ProjectFolder } from "./ProjectFolder";

export const DEFAULT_ASSET_MANIFEST_PATH = "assets/asset-manifest.json";

const emptyManifestData = (): AssetManifest => ({
  version: 1,
  assets: [],
});

export class AssetManifestStore {
  private _manifest: AssetManifest = emptyManifestData();
  private _issues: AssetManifestIssue[] = [];
  private _version = 0;
  private _projectFolderOpen: boolean;
  private readonly _projectFolderUnsubscribe: () => void;
  private readonly _listeners = new Set<() => void>();
  private readonly _warmups = new Set<AssetGraphPreloadResult>();

  constructor(
    private readonly _projectFolder: ProjectFolder,
    private readonly _assetManager: AssetManager,
    private readonly _projectResolver: AssetUriResolver,
    private readonly _path = DEFAULT_ASSET_MANIFEST_PATH
  ) {
    this._projectFolderOpen = this._projectFolder.isOpen;
    this._projectFolderUnsubscribe = this._projectFolder.subscribe(
      this.handleProjectFolderChange
    );
    this.attachAssetManager();
  }

  get path(): string {
    return this._path;
  }

  get manifest(): AssetManifest {
    return this._manifest;
  }

  get issues(): readonly AssetManifestIssue[] {
    return this._issues;
  }

  get hasIssues(): boolean {
    return this._issues.length > 0;
  }

  subscribe = (callback: () => void): (() => void) => {
    this._listeners.add(callback);
    return () => {
      this._listeners.delete(callback);
    };
  };

  getSnapshot = (): number => {
    return this._version;
  };

  setRaw(input: unknown): void {
    const { manifest, issues } = parseAssetManifest(input);
    this._manifest = manifest;
    this._issues = issues;
    this.attachAssetManager();
    this._notify();
  }

  setManifest(manifest: AssetManifest): void {
    this.setRaw(manifest);
  }

  async load(): Promise<boolean> {
    if (!this._projectFolder.isOpen) {
      this.setManifest(emptyManifestData());
      return false;
    }

    try {
      const file = await this._projectFolder.getFile(this._path);
      const text = await file.text();
      this.setRaw(JSON.parse(text));
      return true;
    } catch (error) {
      this.setManifest(emptyManifestData());
      if (error instanceof SyntaxError) {
        this._issues = [
          {
            path: "$",
            message: `Invalid asset manifest JSON: ${error.message}`,
          },
        ];
        this._notify();
      }
      return false;
    }
  }

  async save(): Promise<void> {
    await this._projectFolder.writeTextFile(
      this._path,
      `${JSON.stringify(this._manifest, null, 2)}\n`,
      "application/json"
    );
  }

  attachAssetManager(): void {
    this._assetManager.uriResolver = createManifestUriResolver(
      this._manifest,
      {
        next: (uri) => this._projectResolver.resolve(uri),
      }
    );
  }

  preload(
    idOrEntry: string | AssetManifestEntry,
    options: AssetGraphPreloadOptions = {}
  ): AssetGraphPreloadResult {
    const warmup = preloadAssetGraph(
      this._assetManager,
      this._manifest,
      idOrEntry,
      {
        ...options,
        uriMode: options.uriMode ?? "stable",
      }
    );

    let released = false;
    const tracked: AssetGraphPreloadResult = {
      requested: warmup.requested,
      missing: warmup.missing,
      release: () => {
        if (released) {
          return;
        }
        released = true;
        warmup.release();
        this._warmups.delete(tracked);
      },
    };

    this._warmups.add(tracked);
    return tracked;
  }

  releaseWarmups(): void {
    for (const warmup of Array.from(this._warmups)) {
      warmup.release();
    }
  }

  dispose(): void {
    this.releaseWarmups();
    this._projectFolderUnsubscribe();
    this._listeners.clear();
  }

  private handleProjectFolderChange = (): void => {
    const isOpen = this._projectFolder.isOpen;
    if (isOpen === this._projectFolderOpen) {
      return;
    }

    this._projectFolderOpen = isOpen;
    if (isOpen) {
      void this.load();
    } else {
      this.releaseWarmups();
      this.setManifest(emptyManifestData());
    }
  };

  private _notify(): void {
    this._version++;
    for (const listener of this._listeners) {
      listener();
    }
  }
}
