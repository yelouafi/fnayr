export type { FileNode, FolderNode, TreeNode } from "@fnayr/shared";
import type { TreeNode } from "@fnayr/shared";

export type ProjectSceneSummary = {
  id: string;
  name: string;
  created_at?: string;
  updated_at?: string;
};

export type SavedScenePayload = {
  id: string;
  name: string;
  data: unknown;
  created_at?: string;
  updated_at?: string;
};

export type ProjectObjectUrl = string | Promise<string>;

export type ProjectStatus =
  | "closed"
  | "opening"
  | "open"
  | "unsupported"
  | "permission-denied"
  | "cancelled"
  | "invalid"
  | "error";

export type ProjectMetadata = {
  version: 1;
  name: string;
  createdAt: string;
  updatedAt: string;
};

export type ProjectRestoreOptions = {
  requestPermission?: boolean;
};

export type ProjectSceneErrorCode =
  | "not-found"
  | "invalid"
  | "permission-denied"
  | "error";

export class ProjectSceneError extends Error {
  readonly code: ProjectSceneErrorCode;
  readonly sceneId: string | undefined;

  constructor(
    code: ProjectSceneErrorCode,
    message: string,
    sceneId?: string
  ) {
    super(message);
    this.name = "ProjectSceneError";
    this.code = code;
    this.sceneId = sceneId;
  }
}

export function isProjectSceneError(
  error: unknown,
  code?: ProjectSceneErrorCode
): error is ProjectSceneError {
  return (
    error instanceof ProjectSceneError &&
    (code === undefined || error.code === code)
  );
}

export interface ProjectSceneStore {
  listScenes(): Promise<ProjectSceneSummary[]>;
  loadScene(id: string): Promise<SavedScenePayload>;
  createScene(name: string, data: unknown): Promise<SavedScenePayload>;
  updateScene(
    id: string,
    name: string,
    data: unknown
  ): Promise<SavedScenePayload>;
  deleteScene(id: string): Promise<void>;
}

export interface ProjectFileStore {
  readonly isOpen: boolean;
  readonly name: string | null;
  readonly assetRootName: string | null;
  readonly status: ProjectStatus;
  readonly lastError: string | null;
  readonly metadata: ProjectMetadata | null;

  open(): Promise<boolean>;
  restore(options?: ProjectRestoreOptions): Promise<boolean>;
  close(): void;

  getFile(relativePath: string): Promise<File>;
  deleteFile(relativePath: string): Promise<void>;
  renameFile(fromPath: string, toPath: string): Promise<void>;
  writeFile(
    relativePath: string,
    data: BodyInit,
    mime?: string
  ): Promise<void>;
  writeTextFile(relativePath: string, text: string, mime?: string): Promise<void>;
  createObjectURL(relativePath: string): ProjectObjectUrl;
  revokeObjectURL?(relativePath: string): void;
  revokeObjectURLs?(): void;
  importFile(file: File): Promise<string>;
  listTree(): Promise<TreeNode[]>;

  subscribe(callback: () => void): () => void;
  getSnapshot(): number;
}

export interface ProjectStorage extends ProjectFileStore {
  readonly scenes: ProjectSceneStore;
}
