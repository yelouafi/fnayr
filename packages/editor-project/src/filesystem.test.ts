import { afterEach, describe, expect, it, vi } from "vitest";
import { FileSystemProjectStorage } from "./filesystem";
import { ProjectSceneError } from "./types";
import type {
  ProjectDirectoryHandle,
  ProjectFileHandle,
  ProjectFileSystemHandle,
  ProjectFileWritableStream,
} from "./file-system-types";
import type { DirectoryHandleStore } from "./indexedDbHandles";

function notFound(name: string): Error {
  const error = new Error(`Not found: ${name}`);
  error.name = "NotFoundError";
  return error;
}

class MemoryFileHandle implements ProjectFileHandle {
  readonly kind = "file" as const;
  private blob: Blob;

  constructor(readonly name: string, initial: BlobPart = "") {
    this.blob = initial instanceof Blob ? initial : new Blob([initial]);
  }

  async getFile(): Promise<File> {
    return new File([this.blob], this.name, { type: this.blob.type });
  }

  async createWritable(): Promise<ProjectFileWritableStream> {
    return {
      write: async (data) => {
        this.blob = data instanceof Blob ? data : new Blob([data]);
      },
      close: async () => undefined,
    };
  }
}

class MemoryDirectoryHandle implements ProjectDirectoryHandle {
  readonly kind = "directory" as const;
  readonly children = new Map<string, ProjectFileSystemHandle>();
  permission: PermissionState = "granted";
  permissionAfterRequest: PermissionState | null = null;
  queryPermissionCalls = 0;
  requestPermissionCalls = 0;

  constructor(readonly name: string) {}

  async queryPermission(): Promise<PermissionState> {
    this.queryPermissionCalls++;
    return this.permission;
  }

  async requestPermission(): Promise<PermissionState> {
    this.requestPermissionCalls++;
    if (this.permissionAfterRequest) {
      this.permission = this.permissionAfterRequest;
    }
    return this.permission;
  }

  async getDirectoryHandle(
    name: string,
    options: { create?: boolean } = {}
  ): Promise<ProjectDirectoryHandle> {
    const existing = this.children.get(name);
    if (existing?.kind === "directory") {
      return existing as ProjectDirectoryHandle;
    }
    if (existing) {
      throw new Error(`${name} is not a directory`);
    }
    if (!options.create) {
      throw notFound(name);
    }
    const directory = new MemoryDirectoryHandle(name);
    this.children.set(name, directory);
    return directory;
  }

  async getFileHandle(
    name: string,
    options: { create?: boolean } = {}
  ): Promise<ProjectFileHandle> {
    const existing = this.children.get(name);
    if (existing?.kind === "file") {
      return existing as ProjectFileHandle;
    }
    if (existing) {
      throw new Error(`${name} is not a file`);
    }
    if (!options.create) {
      throw notFound(name);
    }
    const file = new MemoryFileHandle(name);
    this.children.set(name, file);
    return file;
  }

  async removeEntry(name: string): Promise<void> {
    if (!this.children.delete(name)) {
      throw notFound(name);
    }
  }

  async *entries(): AsyncIterableIterator<[string, ProjectFileSystemHandle]> {
    for (const entry of this.children.entries()) {
      yield entry;
    }
  }
}

class MemoryHandleStore implements DirectoryHandleStore {
  handle: ProjectDirectoryHandle | null = null;

  async get(): Promise<ProjectDirectoryHandle | null> {
    return this.handle;
  }

  async set(handle: ProjectDirectoryHandle): Promise<void> {
    this.handle = handle;
  }

  async clear(): Promise<void> {
    this.handle = null;
  }
}

async function writeText(
  root: ProjectDirectoryHandle,
  path: string,
  text: string,
  type = "text/plain"
): Promise<void> {
  const segments = path.split("/");
  const name = segments.pop();
  if (!name) throw new Error("Invalid test path");
  let directory = root;
  for (const segment of segments) {
    directory = await directory.getDirectoryHandle(segment, { create: true });
  }
  const file = await directory.getFileHandle(name, { create: true });
  const writable = await file.createWritable();
  await writable.write(new Blob([text], { type }));
  await writable.close();
}

async function readText(
  root: ProjectDirectoryHandle,
  path: string
): Promise<string> {
  const segments = path.split("/");
  const name = segments.pop();
  if (!name) throw new Error("Invalid test path");
  let directory = root;
  for (const segment of segments) {
    directory = await directory.getDirectoryHandle(segment);
  }
  const file = await directory.getFileHandle(name);
  return (await file.getFile()).text();
}

describe("FileSystemProjectStorage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("opens a picked directory, stores the handle, and exposes project metadata", async () => {
    const root = new MemoryDirectoryHandle("My Project");
    const store = new MemoryHandleStore();
    const storage = new FileSystemProjectStorage({
      handleStore: store,
      picker: async () => root,
    });

    await expect(storage.open()).resolves.toBe(true);

    expect(storage.isOpen).toBe(true);
    expect(storage.name).toBe("My Project");
    expect(storage.assetRootName).toBe("assets");
    expect(storage.status).toBe("open");
    expect(storage.metadata).toMatchObject({
      version: 1,
      name: "My Project",
    });
    expect(store.handle).toBe(root);
    await expect(readText(root, "project.fnayr.json")).resolves.toContain(
      "\"version\": 1"
    );
  });

  it("does not restore a saved directory when read-write permission is denied", async () => {
    const root = new MemoryDirectoryHandle("Denied Project");
    root.permission = "denied";
    const store = new MemoryHandleStore();
    store.handle = root;

    const storage = new FileSystemProjectStorage({ handleStore: store });

    await expect(storage.restore()).resolves.toBe(false);
    expect(storage.isOpen).toBe(false);
    expect(storage.status).toBe("permission-denied");
  });

  it("checks a saved directory silently, then reconnects it from a user action", async () => {
    const root = new MemoryDirectoryHandle("Recent Project");
    root.permission = "prompt";
    root.permissionAfterRequest = "granted";
    const store = new MemoryHandleStore();
    store.handle = root;

    const storage = new FileSystemProjectStorage({ handleStore: store });

    await expect(
      storage.restore({ requestPermission: false })
    ).resolves.toBe(false);
    expect(storage.isOpen).toBe(false);
    expect(storage.status).toBe("permission-denied");
    expect(root.requestPermissionCalls).toBe(0);

    await expect(storage.restore()).resolves.toBe(true);
    expect(storage.isOpen).toBe(true);
    expect(storage.status).toBe("open");
    expect(storage.name).toBe("Recent Project");
    expect(root.requestPermissionCalls).toBe(1);
  });

  it("reports unsupported and invalid project states", async () => {
    const unsupported = new Error("No picker");
    unsupported.name = "NotSupportedError";
    const storage = new FileSystemProjectStorage({
      picker: async () => {
        throw unsupported;
      },
    });

    await expect(storage.open()).resolves.toBe(false);
    expect(storage.status).toBe("unsupported");

    const root = new MemoryDirectoryHandle("Broken Project");
    await writeText(root, "project.fnayr.json", "{", "application/json");
    const invalid = new FileSystemProjectStorage({
      picker: async () => root,
    });

    await expect(invalid.open()).resolves.toBe(false);
    expect(invalid.status).toBe("invalid");
    expect(invalid.lastError).toMatch(/project\.fnayr\.json/);
  });

  it("imports files into inferred folders with deduplicated names and hides scenes from the asset tree", async () => {
    const root = new MemoryDirectoryHandle("My Project");
    const storage = new FileSystemProjectStorage({ directoryHandle: root });

    await writeText(
      root,
      "project.fnayr.json",
      JSON.stringify({
        version: 1,
        name: "My Project",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      }),
      "application/json"
    );
    await storage.importFile(new File(["a"], "brick.png", { type: "image/png" }));
    await storage.importFile(new File(["b"], "brick.png", { type: "image/png" }));
    await storage.scenes.createScene("Scene", { version: 1, entities: [] });

    await expect(storage.listTree()).resolves.toEqual([
      {
        kind: "directory",
        name: "textures",
        path: "textures",
        children: [
          { kind: "file", name: "brick_1.png", path: "textures/brick_1.png" },
          { kind: "file", name: "brick.png", path: "textures/brick.png" },
        ],
      },
    ]);
  });

  it("reads, writes, renames, deletes, and invalidates cached object URLs", async () => {
    const createObjectURL = vi.fn((file: Blob) => `blob:${(file as File).name}`);
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
    const root = new MemoryDirectoryHandle("My Project");
    const storage = new FileSystemProjectStorage({ directoryHandle: root });

    await storage.writeTextFile("materials/mat.json", "{\"name\":\"A\"}", "application/json");
    await expect((await storage.getFile("materials/mat.json")).text()).resolves.toBe(
      "{\"name\":\"A\"}"
    );

    await expect(storage.createObjectURL("materials/mat.json")).resolves.toBe(
      "blob:mat.json"
    );
    await expect(storage.createObjectURL("materials/mat.json")).resolves.toBe(
      "blob:mat.json"
    );
    expect(createObjectURL).toHaveBeenCalledTimes(1);

    await storage.renameFile("materials/mat.json", "materials/renamed.json");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mat.json");
    await expect(storage.getFile("materials/mat.json")).rejects.toThrow();
    await expect((await storage.getFile("materials/renamed.json")).text()).resolves.toBe(
      "{\"name\":\"A\"}"
    );

    await storage.deleteFile("materials/renamed.json");
    await expect(storage.getFile("materials/renamed.json")).rejects.toThrow();
  });

  it("stores scenes as JSON files in the project folder", async () => {
    const root = new MemoryDirectoryHandle("My Project");
    const storage = new FileSystemProjectStorage({
      directoryHandle: root,
      idGenerator: () => "scene-1",
      now: () => new Date("2026-01-02T03:04:05.000Z"),
    });

    await expect(
      storage.scenes.createScene("Opening", { version: 1, entities: [] })
    ).resolves.toMatchObject({
      id: "scene-1",
      name: "Opening",
      created_at: "2026-01-02T03:04:05.000Z",
    });

    await expect(storage.scenes.listScenes()).resolves.toEqual([
      {
        id: "scene-1",
        name: "Opening",
        created_at: "2026-01-02T03:04:05.000Z",
        updated_at: "2026-01-02T03:04:05.000Z",
      },
    ]);

    await expect(storage.scenes.loadScene("scene-1")).resolves.toMatchObject({
      id: "scene-1",
      name: "Opening",
      data: { version: 1, entities: [] },
    });

    await storage.scenes.updateScene("scene-1", "Renamed", {
      version: 1,
      entities: [{ id: 1, components: {} }],
    });
    await expect(storage.scenes.loadScene("scene-1")).resolves.toMatchObject({
      name: "Renamed",
      data: { entities: [{ id: 1, components: {} }] },
    });

    await storage.scenes.deleteScene("scene-1");
    await expect(storage.scenes.listScenes()).resolves.toEqual([]);
  });

  it("treats an empty project as a valid project with no scenes", async () => {
    const root = new MemoryDirectoryHandle("Empty Project");
    const storage = new FileSystemProjectStorage({ directoryHandle: root });

    await expect(storage.listTree()).resolves.toEqual([]);
    await expect(storage.scenes.listScenes()).resolves.toEqual([]);
  });

  it("reports a missing scene file as a project scene error", async () => {
    const root = new MemoryDirectoryHandle("My Project");
    const storage = new FileSystemProjectStorage({ directoryHandle: root });

    let error: unknown;
    try {
      await storage.scenes.loadScene("missing");
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ProjectSceneError);
    expect(error).toMatchObject({
      code: "not-found",
      sceneId: "missing",
      message: "Scene file not found: missing",
    });
  });

  it("reports malformed scene files as project scene errors when loaded", async () => {
    const root = new MemoryDirectoryHandle("My Project");
    const storage = new FileSystemProjectStorage({ directoryHandle: root });
    await writeText(root, "scenes/bad.json", "{", "application/json");

    let error: unknown;
    try {
      await storage.scenes.loadScene("bad");
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ProjectSceneError);
    expect(error).toMatchObject({
      code: "invalid",
      sceneId: "bad",
      message: "Scene file contains invalid JSON: bad",
    });
  });

  it("ignores malformed scene JSON files when listing scenes", async () => {
    const root = new MemoryDirectoryHandle("My Project");
    const storage = new FileSystemProjectStorage({ directoryHandle: root });
    await writeText(root, "scenes/bad.json", "{", "application/json");
    await writeText(
      root,
      "scenes/good.json",
      JSON.stringify({
        id: "good",
        name: "Good",
        data: { version: 1, entities: [] },
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      }),
      "application/json"
    );

    await expect(storage.scenes.listScenes()).resolves.toEqual([
      {
        id: "good",
        name: "Good",
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ]);
  });
});
