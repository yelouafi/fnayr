import {
  deduplicateName,
  inferSubfolder,
  type TreeNode,
} from "@fnayr/shared";
import type {
  DirectoryPicker,
  FileSystemPermissionMode,
  ProjectDirectoryHandle,
  ProjectFileHandle,
  ProjectFileSystemHandle,
} from "./file-system-types";
import {
  IndexedDbDirectoryHandleStore,
  type DirectoryHandleStore,
} from "./indexedDbHandles";
import { ProjectSceneError } from "./types";
import type {
  ProjectSceneStore,
  ProjectSceneSummary,
  ProjectStorage,
  ProjectMetadata,
  ProjectStatus,
  ProjectRestoreOptions,
  SavedScenePayload,
} from "./types";

export type FileSystemProjectStorageOptions = {
  directoryHandle?: ProjectDirectoryHandle;
  handleStore?: DirectoryHandleStore;
  picker?: DirectoryPicker;
  idGenerator?: () => string;
  now?: () => Date;
};

type SceneFilePayload = SavedScenePayload & {
  created_at: string;
  updated_at: string;
};

const SCENES_DIR = "scenes";
const PROJECT_FILE_PATH = "project.fnayr.json";
const PROJECT_FORMAT_VERSION = 1;
const INTERNAL_ROOT_NAMES = new Set([SCENES_DIR, PROJECT_FILE_PATH]);

class ProjectFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProjectFormatError";
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function errorName(error: unknown): string {
  return error instanceof Error || error instanceof DOMException
    ? error.name
    : "";
}

function statusForOpenError(error: unknown): ProjectStatus {
  switch (errorName(error)) {
    case "AbortError":
      return "cancelled";
    case "NotAllowedError":
    case "SecurityError":
      return "permission-denied";
    case "NotSupportedError":
      return "unsupported";
    case "ProjectFormatError":
      return "invalid";
    default:
      return "error";
  }
}

function isNotFoundError(error: unknown): boolean {
  return (
    error instanceof DOMException && error.name === "NotFoundError"
  ) || (
    error instanceof Error && error.name === "NotFoundError"
  );
}

function isPermissionError(error: unknown): boolean {
  const name = errorName(error);
  return name === "NotAllowedError" || name === "SecurityError";
}

function splitPath(relativePath: string): string[] {
  const path = relativePath.replace(/\\/g, "/").trim();
  if (!path || path.startsWith("/")) {
    throw new Error(`Invalid project path: ${relativePath}`);
  }
  const segments = path.split("/").filter(Boolean);
  if (segments.some((segment) => segment === "." || segment === "..")) {
    throw new Error(`Invalid project path: ${relativePath}`);
  }
  return segments;
}

function scenePath(id: string): string {
  return `${SCENES_DIR}/${id}.json`;
}

function defaultPicker(): Promise<ProjectDirectoryHandle> {
  const picker = (globalThis as {
    showDirectoryPicker?: (options?: {
      mode?: FileSystemPermissionMode;
    }) => Promise<ProjectDirectoryHandle>;
  }).showDirectoryPicker;
  if (!picker) {
    const error = new Error("File System Access API is not available in this browser");
    error.name = "NotSupportedError";
    throw error;
  }
  return picker({ mode: "readwrite" });
}

async function ensurePermission(
  handle: ProjectDirectoryHandle,
  mode: FileSystemPermissionMode = "readwrite",
  options: { requestPermission?: boolean } = {}
): Promise<boolean> {
  const shouldRequestPermission = options.requestPermission ?? true;
  if (!handle.queryPermission && !handle.requestPermission) {
    return true;
  }

  const descriptor = { mode };
  let queried: PermissionState | undefined;
  try {
    queried = await handle.queryPermission?.(descriptor);
  } catch (error) {
    if (isPermissionError(error)) {
      return false;
    }
    throw error;
  }

  if (queried === "granted") {
    return true;
  }

  if (!shouldRequestPermission) {
    return false;
  }

  let requested: PermissionState | undefined;
  try {
    requested = await handle.requestPermission?.(descriptor);
  } catch (error) {
    if (isPermissionError(error)) {
      return false;
    }
    throw error;
  }
  return requested === undefined || requested === "granted";
}

async function getParentDirectory(
  root: ProjectDirectoryHandle,
  relativePath: string,
  options: { create: boolean }
): Promise<{ directory: ProjectDirectoryHandle; name: string }> {
  const segments = splitPath(relativePath);
  const name = segments.pop();
  if (!name) {
    throw new Error(`Invalid project path: ${relativePath}`);
  }

  let directory = root;
  for (const segment of segments) {
    directory = await directory.getDirectoryHandle(segment, {
      create: options.create,
    });
  }
  return { directory, name };
}

async function getFileHandle(
  root: ProjectDirectoryHandle,
  relativePath: string,
  options: { create: boolean }
): Promise<ProjectFileHandle> {
  const { directory, name } = await getParentDirectory(root, relativePath, {
    create: options.create,
  });
  return directory.getFileHandle(name, { create: options.create });
}

async function bodyToBlob(data: BodyInit, mime: string): Promise<Blob> {
  if (data instanceof Blob) {
    return data;
  }
  const blob = await new Response(data).blob();
  if (blob.type || !mime) {
    return blob;
  }
  return new Blob([blob], { type: mime });
}

async function writeFileHandle(
  handle: ProjectFileHandle,
  data: BodyInit,
  mime: string
): Promise<void> {
  const blob = await bodyToBlob(data, mime);
  const writable = await handle.createWritable();
  await writable.write(blob);
  await writable.close();
}

async function* directoryEntries(
  directory: ProjectDirectoryHandle
): AsyncIterableIterator<[string, ProjectFileSystemHandle]> {
  if (directory.entries) {
    yield* directory.entries();
    return;
  }
  if (directory.values) {
    for await (const handle of directory.values()) {
      yield [handle.name, handle];
    }
    return;
  }
  throw new Error("Directory handle does not support iteration");
}

async function scanDirectory(
  directory: ProjectDirectoryHandle,
  basePath = ""
): Promise<TreeNode[]> {
  const dirs: TreeNode[] = [];
  const files: TreeNode[] = [];

  for await (const [name, handle] of directoryEntries(directory)) {
    const path = basePath ? `${basePath}/${name}` : name;
    if (handle.kind === "directory") {
      dirs.push({
        kind: "directory",
        name,
        path,
        children: await scanDirectory(handle as ProjectDirectoryHandle, path),
      });
    } else {
      files.push({ kind: "file", name, path });
    }
  }

  dirs.sort((a, b) => a.name.localeCompare(b.name));
  files.sort((a, b) => a.name.localeCompare(b.name));
  return [...dirs, ...files];
}

function isSceneFileName(name: string): boolean {
  return name.endsWith(".json");
}

function sceneIdFromFileName(name: string): string {
  return name.slice(0, -".json".length);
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

function isProjectMetadata(value: unknown): value is ProjectMetadata {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.version === PROJECT_FORMAT_VERSION &&
    typeof record.name === "string" &&
    typeof record.createdAt === "string" &&
    typeof record.updatedAt === "string"
  );
}

function createProjectMetadata(
  root: ProjectDirectoryHandle,
  now: () => Date
): ProjectMetadata {
  const timestamp = now().toISOString();
  return {
    version: PROJECT_FORMAT_VERSION,
    name: root.name,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

async function writeProjectMetadata(
  root: ProjectDirectoryHandle,
  metadata: ProjectMetadata
): Promise<void> {
  const handle = await getFileHandle(root, PROJECT_FILE_PATH, { create: true });
  await writeFileHandle(
    handle,
    `${JSON.stringify(metadata, null, 2)}\n`,
    "application/json"
  );
}

async function ensureProjectMetadata(
  root: ProjectDirectoryHandle,
  now: () => Date
): Promise<ProjectMetadata> {
  try {
    const file = await getFileHandle(root, PROJECT_FILE_PATH, {
      create: false,
    }).then((handle) => handle.getFile());
    const parsed = JSON.parse(await file.text()) as unknown;
    if (!isProjectMetadata(parsed)) {
      throw new ProjectFormatError("Invalid project.fnayr.json format");
    }
    return parsed;
  } catch (error) {
    if (!isNotFoundError(error)) {
      if (error instanceof SyntaxError) {
        throw new ProjectFormatError("Invalid project.fnayr.json JSON");
      }
      throw error;
    }

    const metadata = createProjectMetadata(root, now);
    await writeProjectMetadata(root, metadata);
    return metadata;
  }
}

class FileSystemProjectSceneStore implements ProjectSceneStore {
  constructor(
    private readonly getRoot: () => ProjectDirectoryHandle,
    private readonly idGenerator: () => string,
    private readonly now: () => Date,
    private readonly touchProject: () => Promise<void>,
    private readonly notifyMutation: () => void
  ) {}

  async listScenes(): Promise<ProjectSceneSummary[]> {
    let scenesDir: ProjectDirectoryHandle;
    try {
      scenesDir = await this.getRoot().getDirectoryHandle(SCENES_DIR);
    } catch (error) {
      if (isNotFoundError(error)) return [];
      throw error;
    }

    const scenes: ProjectSceneSummary[] = [];
    for await (const [name, handle] of directoryEntries(scenesDir)) {
      if (handle.kind !== "file" || !isSceneFileName(name)) {
        continue;
      }
      try {
        const payload = await this.readScenePayload(sceneIdFromFileName(name));
        scenes.push({
          id: payload.id,
          name: payload.name,
          created_at: payload.created_at,
          updated_at: payload.updated_at,
        });
      } catch {
        // Ignore malformed scene files so one bad file does not hide the rest.
      }
    }

    return scenes.sort((a, b) => a.name.localeCompare(b.name));
  }

  async loadScene(id: string): Promise<SavedScenePayload> {
    return this.readScenePayload(id);
  }

  async createScene(name: string, data: unknown): Promise<SavedScenePayload> {
    const id = this.idGenerator();
    const now = this.now().toISOString();
    const payload: SceneFilePayload = {
      id,
      name,
      data,
      created_at: now,
      updated_at: now,
    };
    await this.writeScenePayload(payload);
    await this.touchProject();
    this.notifyMutation();
    return payload;
  }

  async updateScene(
    id: string,
    name: string,
    data: unknown
  ): Promise<SavedScenePayload> {
    const existing = await this.readScenePayload(id);
    const now = this.now().toISOString();
    const payload: SceneFilePayload = {
      ...existing,
      name,
      data,
      updated_at: now,
      created_at: existing.created_at || now,
    };
    await this.writeScenePayload(payload);
    await this.touchProject();
    this.notifyMutation();
    return payload;
  }

  async deleteScene(id: string): Promise<void> {
    let scenesDir: ProjectDirectoryHandle;
    try {
      scenesDir = await this.getRoot().getDirectoryHandle(SCENES_DIR);
    } catch (error) {
      if (isNotFoundError(error)) return;
      throw error;
    }

    try {
      await scenesDir.removeEntry(`${id}.json`);
    } catch (error) {
      if (!isNotFoundError(error)) throw error;
    }
    await this.touchProject();
    this.notifyMutation();
  }

  private async readScenePayload(id: string): Promise<SceneFilePayload> {
    try {
      const file = await getFileHandle(this.getRoot(), scenePath(id), {
        create: false,
      }).then((handle) => handle.getFile());
      let parsed: unknown;
      try {
        parsed = JSON.parse(await file.text()) as unknown;
      } catch (error) {
        if (error instanceof SyntaxError) {
          throw new ProjectSceneError(
            "invalid",
            `Scene file contains invalid JSON: ${id}`,
            id
          );
        }
        throw error;
      }
      if (!isScenePayload(parsed)) {
        throw new ProjectSceneError(
          "invalid",
          `Scene file returned an invalid payload: ${id}`,
          id
        );
      }
      return {
        id: parsed.id,
        name: parsed.name,
        data: parsed.data,
        created_at:
          typeof (parsed as { created_at?: unknown }).created_at === "string"
            ? (parsed as { created_at: string }).created_at
            : "",
        updated_at:
          typeof (parsed as { updated_at?: unknown }).updated_at === "string"
            ? (parsed as { updated_at: string }).updated_at
            : "",
      };
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new ProjectSceneError(
          "not-found",
          `Scene file not found: ${id}`,
          id
        );
      }
      throw error;
    }
  }

  private async writeScenePayload(payload: SceneFilePayload): Promise<void> {
    const handle = await getFileHandle(this.getRoot(), scenePath(payload.id), {
      create: true,
    });
    await writeFileHandle(
      handle,
      `${JSON.stringify(payload, null, 2)}\n`,
      "application/json"
    );
  }
}

export class FileSystemProjectStorage implements ProjectStorage {
  readonly scenes: ProjectSceneStore;
  private root: ProjectDirectoryHandle | null;
  private projectMetadata: ProjectMetadata | null = null;
  private projectStatus: ProjectStatus;
  private projectError: string | null = null;
  private readonly handleStore: DirectoryHandleStore;
  private readonly picker: DirectoryPicker;
  private readonly idGenerator: () => string;
  private readonly now: () => Date;
  private readonly objectUrls = new Map<string, string>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor(options: FileSystemProjectStorageOptions = {}) {
    this.root = options.directoryHandle ?? null;
    this.projectStatus = this.root ? "open" : "closed";
    this.handleStore =
      options.handleStore ?? new IndexedDbDirectoryHandleStore();
    this.picker = options.picker ?? defaultPicker;
    this.idGenerator = options.idGenerator ?? (() => crypto.randomUUID());
    this.now = options.now ?? (() => new Date());
    this.scenes = new FileSystemProjectSceneStore(
      this.getRoot,
      this.idGenerator,
      this.now,
      this.touchProject,
      () => this.notify()
    );
  }

  get isOpen(): boolean {
    return this.root !== null;
  }

  get name(): string | null {
    return this.projectMetadata?.name ?? this.root?.name ?? null;
  }

  get assetRootName(): string | null {
    return this.root ? "assets" : null;
  }

  get status(): ProjectStatus {
    return this.projectStatus;
  }

  get lastError(): string | null {
    return this.projectError;
  }

  get metadata(): ProjectMetadata | null {
    return this.projectMetadata;
  }

  async open(): Promise<boolean> {
    this.setStatus("opening");
    try {
      const handle = await this.picker();
      if (!(await ensurePermission(handle))) {
        this.setRoot(null, null, "permission-denied");
        return false;
      }
      const metadata = await ensureProjectMetadata(handle, this.now);
      await this.handleStore.set(handle);
      this.setRoot(handle, metadata, "open");
      return true;
    } catch (error) {
      this.setRoot(null, null, statusForOpenError(error), errorMessage(error));
      return false;
    }
  }

  async restore(options: ProjectRestoreOptions = {}): Promise<boolean> {
    this.setStatus("opening");
    try {
      const handle = await this.handleStore.get();
      if (
        !handle ||
        !(await ensurePermission(handle, "readwrite", {
          requestPermission: options.requestPermission ?? true,
        }))
      ) {
        this.setRoot(null, null, handle ? "permission-denied" : "closed");
        return false;
      }
      const metadata = await ensureProjectMetadata(handle, this.now);
      this.setRoot(handle, metadata, "open");
      return true;
    } catch (error) {
      this.setRoot(null, null, statusForOpenError(error), errorMessage(error));
      return false;
    }
  }

  close(): void {
    this.setRoot(null, null, "closed");
  }

  async getFile(relativePath: string): Promise<File> {
    return getFileHandle(this.getRoot(), relativePath, {
      create: false,
    }).then((handle) => handle.getFile());
  }

  async deleteFile(relativePath: string): Promise<void> {
    const { directory, name } = await getParentDirectory(
      this.getRoot(),
      relativePath,
      { create: false }
    );
    await directory.removeEntry(name);
    this.revokeObjectURL(relativePath);
    await this.touchProject();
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
    const handle = await getFileHandle(this.getRoot(), relativePath, {
      create: true,
    });
    await writeFileHandle(handle, data, mime);
    this.revokeObjectURL(relativePath);
    if (relativePath !== PROJECT_FILE_PATH) {
      await this.touchProject();
    }
    this.notify();
  }

  async writeTextFile(
    relativePath: string,
    text: string,
    mime = "text/plain"
  ): Promise<void> {
    await this.writeFile(relativePath, text, mime);
  }

  async createObjectURL(relativePath: string): Promise<string> {
    const existing = this.objectUrls.get(relativePath);
    if (existing) {
      return existing;
    }

    const file = await this.getFile(relativePath);
    const url = URL.createObjectURL(file);
    this.objectUrls.set(relativePath, url);
    return url;
  }

  revokeObjectURL(relativePath: string): void {
    const existing = this.objectUrls.get(relativePath);
    if (!existing) {
      return;
    }
    URL.revokeObjectURL(existing);
    this.objectUrls.delete(relativePath);
  }

  revokeObjectURLs(): void {
    for (const url of this.objectUrls.values()) {
      URL.revokeObjectURL(url);
    }
    this.objectUrls.clear();
  }

  async importFile(file: File): Promise<string> {
    const subfolder = inferSubfolder(file.name, file.type || "");
    const tree = await this.listTree();
    const folderNode = tree.find(
      (node) => node.kind === "directory" && node.name === subfolder
    );
    const existing = new Set<string>();
    if (folderNode?.kind === "directory") {
      for (const child of folderNode.children) {
        existing.add(child.name);
      }
    }

    const finalName = deduplicateName(existing, file.name);
    const path = `${subfolder}/${finalName}`;
    await this.writeFile(path, file, file.type || "application/octet-stream");
    return path;
  }

  async listTree(): Promise<TreeNode[]> {
    if (!this.root) {
      return [];
    }
    return (await scanDirectory(this.root)).filter(
      (node) => !INTERNAL_ROOT_NAMES.has(node.name)
    );
  }

  subscribe = (callback: () => void): (() => void) => {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  };

  getSnapshot = (): number => {
    return this.version;
  };

  private getRoot = (): ProjectDirectoryHandle => {
    if (!this.root) {
      throw new Error("No project folder is open");
    }
    return this.root;
  };

  private touchProject = async (): Promise<void> => {
    if (!this.root || !this.projectMetadata) {
      return;
    }
    const metadata: ProjectMetadata = {
      ...this.projectMetadata,
      updatedAt: this.now().toISOString(),
    };
    await writeProjectMetadata(this.root, metadata);
    this.projectMetadata = metadata;
  };

  private setRoot(
    next: ProjectDirectoryHandle | null,
    metadata: ProjectMetadata | null,
    status: ProjectStatus,
    error: string | null = null
  ): void {
    if (
      this.root === next &&
      this.projectMetadata === metadata &&
      this.projectStatus === status &&
      this.projectError === error
    ) {
      return;
    }
    this.revokeObjectURLs();
    this.root = next;
    this.projectMetadata = metadata;
    this.projectStatus = status;
    this.projectError = error;
    this.notify();
  }

  private setStatus(status: ProjectStatus, error: string | null = null): void {
    if (this.projectStatus === status && this.projectError === error) {
      return;
    }
    this.projectStatus = status;
    this.projectError = error;
    this.notify();
  }

  private notify(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }
}
