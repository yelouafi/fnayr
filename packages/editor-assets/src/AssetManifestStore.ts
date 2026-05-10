import type {
  AssetGraphPreloadOptions,
  AssetGraphPreloadResult,
  AssetManifest,
  AssetManifestEntry,
  AssetManifestIssue,
} from "@fnayr/assets";
import {
  AssetManager,
  createManifestUriResolver,
  getAssetManifestEntry,
  parseAssetManifest,
  preloadAssetGraph,
} from "@fnayr/assets";
import type { AssetUriResolver } from "./AssetUriResolver";
import type { ProjectFolder } from "./ProjectFolder";

export const DEFAULT_ASSET_MANIFEST_PATH = "assets/asset-manifest.json";
export const DEFAULT_ASSET_MANIFEST_SCHEME = "asset";

export type ImportedAssetCatalogInput = {
  uri: string;
  type: string;
  sub?: string;
  label?: string;
  tags?: string[];
  thumbnail?: string;
  meta?: Record<string, unknown>;
};

export type AssetManifestReference = {
  entry: AssetManifestEntry;
  kind: "entry" | "dependency";
  dependency?: AssetManifestEntry["dependencies"][number];
};

const emptyManifestData = (): AssetManifest => ({
  version: 1,
  assets: [],
});

function labelFromPath(path: string): string {
  const name = path.split("/").pop() ?? path;
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

function humanizeLabel(value: string): string {
  return value
    .trim()
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function materialStemFromLabel(label: string): string {
  return label.endsWith(".material")
    ? label.slice(0, -".material".length)
    : label;
}

function renamedLabelForPath(
  currentLabel: string,
  fromUri: string,
  toUri: string
): string {
  const previousLabel = labelFromPath(fromUri);
  const nextLabel = labelFromPath(toUri);
  const previousMaterialStem = materialStemFromLabel(previousLabel);
  const nextMaterialStem = materialStemFromLabel(nextLabel);
  const candidates: Array<[string, string]> = [
    [previousLabel, nextLabel],
    [humanizeLabel(previousLabel), humanizeLabel(nextLabel)],
  ];

  if (previousMaterialStem !== previousLabel) {
    candidates.push(
      [humanizeLabel(previousMaterialStem), humanizeLabel(nextMaterialStem)],
      [
        `${humanizeLabel(previousMaterialStem)} Material`,
        `${humanizeLabel(nextMaterialStem)} Material`,
      ]
    );
  }

  return candidates.find(([label]) => label === currentLabel)?.[1] ?? currentLabel;
}

function assetIdFromPath(path: string): string {
  const withoutExtension = path
    .split("/")
    .map((segment) => {
      const dot = segment.lastIndexOf(".");
      return dot > 0 ? segment.slice(0, dot) : segment;
    })
    .join("-");
  const slug = withoutExtension
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "asset";
}

function stableAssetUri(id: string, scheme = DEFAULT_ASSET_MANIFEST_SCHEME): string {
  return `${scheme}:${id}`;
}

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

  getEntry(id: string): AssetManifestEntry | undefined {
    return getAssetManifestEntry(this._manifest, id);
  }

  getEntryByUri(uri: string): AssetManifestEntry | undefined {
    return this._manifest.assets.find((entry) => entry.uri === uri);
  }

  getEntriesByUri(uri: string): AssetManifestEntry[] {
    return this._manifest.assets.filter((entry) => entry.uri === uri);
  }

  stableUriForEntry(entry: AssetManifestEntry): string {
    return stableAssetUri(entry.id);
  }

  getStableUriForPath(uri: string): string | undefined {
    const entry = this.getEntryByUri(uri);
    return entry ? this.stableUriForEntry(entry) : undefined;
  }

  resolveCatalogUri(uri: string): string {
    const prefix = `${DEFAULT_ASSET_MANIFEST_SCHEME}:`;
    if (!uri.startsWith(prefix)) {
      return uri;
    }

    const entry = this.getEntry(uri.slice(prefix.length));
    return entry?.uri ?? uri;
  }

  upsertImportedAsset(input: ImportedAssetCatalogInput): AssetManifestEntry {
    const existing = this.getEntryByUri(input.uri);
    const entry = existing
      ? {
          ...existing,
          type: input.type,
          uri: input.uri,
          ...(input.sub !== undefined ? { sub: input.sub } : {}),
          label: input.label ?? existing.label,
          tags: input.tags ?? existing.tags,
          meta: { ...existing.meta, ...(input.meta ?? {}) },
        }
      : {
          id: this.createUniqueId(input.uri),
          type: input.type,
          uri: input.uri,
          ...(input.sub !== undefined ? { sub: input.sub } : {}),
          label: input.label ?? labelFromPath(input.uri),
          tags: input.tags ?? [],
          dependencies: [],
          meta: input.meta ?? {},
        };

    if (input.thumbnail !== undefined) {
      entry.thumbnail = input.thumbnail;
    }

    const assets = existing
      ? this._manifest.assets.map((asset) =>
          asset.id === existing.id ? entry : asset
        )
      : [...this._manifest.assets, entry];

    this.setManifest({
      ...this._manifest,
      assets,
    });

    return this.getEntry(entry.id) ?? entry;
  }

  removeEntriesByUri(uri: string): AssetManifestEntry[] {
    const removed = this.getEntriesByUri(uri);
    if (removed.length === 0) {
      return [];
    }

    const removedIds = new Set(removed.map((entry) => entry.id));
    this.setManifest({
      ...this._manifest,
      assets: this._manifest.assets.filter(
        (entry) => !removedIds.has(entry.id)
      ),
    });
    return removed;
  }

  renameUri(fromUri: string, toUri: string): AssetManifestEntry[] {
    if (!fromUri || !toUri || fromUri === toUri) {
      return [];
    }

    const renamed: AssetManifestEntry[] = [];
    let changed = false;

    const assets = this._manifest.assets.map((entry) => {
      const nextEntry =
        entry.uri === fromUri
          ? {
              ...entry,
              uri: toUri,
              label: renamedLabelForPath(entry.label, fromUri, toUri),
            }
          : entry;
      const dependencies = nextEntry.dependencies.map((dependency) =>
        dependency.uri === fromUri
          ? {
              ...dependency,
              uri: toUri,
            }
          : dependency
      );
      const dependenciesChanged = dependencies.some(
        (dependency, index) => dependency !== nextEntry.dependencies[index]
      );

      if (nextEntry !== entry || dependenciesChanged) {
        changed = true;
      }
      const finalEntry = dependenciesChanged
        ? { ...nextEntry, dependencies }
        : nextEntry;
      if (entry.uri === fromUri) {
        renamed.push(finalEntry);
      }
      return finalEntry;
    });

    if (!changed) {
      return [];
    }

    this.setManifest({
      ...this._manifest,
      assets,
    });
    return renamed;
  }

  findReferencesToUri(uri: string): AssetManifestReference[] {
    const ownedIds = new Set(
      this.getEntriesByUri(uri).map((entry) => entry.id)
    );
    const references: AssetManifestReference[] = [];

    for (const entry of this._manifest.assets) {
      if (entry.uri === uri) {
        references.push({ entry, kind: "entry" });
      }

      for (const dependency of entry.dependencies) {
        if (
          dependency.uri === uri ||
          (dependency.id !== undefined && ownedIds.has(dependency.id))
        ) {
          references.push({ entry, kind: "dependency", dependency });
        }
      }
    }

    return references;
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

  private createUniqueId(uri: string): string {
    const base = assetIdFromPath(uri);
    const used = new Set(this._manifest.assets.map((entry) => entry.id));
    if (!used.has(base)) {
      return base;
    }

    let suffix = 2;
    while (used.has(`${base}-${suffix}`)) {
      suffix++;
    }
    return `${base}-${suffix}`;
  }

  private _notify(): void {
    this._version++;
    for (const listener of this._listeners) {
      listener();
    }
  }
}
