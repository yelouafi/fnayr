import type { ProjectDirectoryHandle } from "./file-system-types";

export type DirectoryHandleStore = {
  get(): Promise<ProjectDirectoryHandle | null>;
  set(handle: ProjectDirectoryHandle): Promise<void>;
  clear(): Promise<void>;
};

export type IndexedDbDirectoryHandleStoreOptions = {
  dbName?: string;
  storeName?: string;
  key?: string;
};

const DEFAULT_DB_NAME = "fnayr-editor-project";
const DEFAULT_STORE_NAME = "handles";
const DEFAULT_KEY = "last-project-directory";

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

export class IndexedDbDirectoryHandleStore implements DirectoryHandleStore {
  private readonly dbName: string;
  private readonly storeName: string;
  private readonly key: string;

  constructor(options: IndexedDbDirectoryHandleStoreOptions = {}) {
    this.dbName = options.dbName ?? DEFAULT_DB_NAME;
    this.storeName = options.storeName ?? DEFAULT_STORE_NAME;
    this.key = options.key ?? DEFAULT_KEY;
  }

  async get(): Promise<ProjectDirectoryHandle | null> {
    if (typeof indexedDB === "undefined") {
      return null;
    }
    const db = await this.openDb();
    try {
      const tx = db.transaction(this.storeName, "readonly");
      const value = await requestResult(
        tx.objectStore(this.storeName).get(this.key)
      );
      return (value as ProjectDirectoryHandle | undefined) ?? null;
    } finally {
      db.close();
    }
  }

  async set(handle: ProjectDirectoryHandle): Promise<void> {
    if (typeof indexedDB === "undefined") {
      return;
    }
    const db = await this.openDb();
    try {
      const tx = db.transaction(this.storeName, "readwrite");
      await requestResult(
        tx.objectStore(this.storeName).put(handle, this.key)
      );
    } finally {
      db.close();
    }
  }

  async clear(): Promise<void> {
    if (typeof indexedDB === "undefined") {
      return;
    }
    const db = await this.openDb();
    try {
      const tx = db.transaction(this.storeName, "readwrite");
      await requestResult(tx.objectStore(this.storeName).delete(this.key));
    } finally {
      db.close();
    }
  }

  private openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(this.storeName)) {
          db.createObjectStore(this.storeName);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(request.error ?? new Error("Failed to open IndexedDB"));
    });
  }
}
