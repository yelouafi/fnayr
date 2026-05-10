export type FileSystemPermissionMode = "read" | "readwrite";

export type FileSystemHandlePermissionDescriptor = {
  mode?: FileSystemPermissionMode;
};

export type FileSystemHandlePermissionState = PermissionState;

export interface ProjectFileSystemHandle {
  readonly kind: "file" | "directory";
  readonly name: string;
  queryPermission?(
    descriptor?: FileSystemHandlePermissionDescriptor
  ): Promise<FileSystemHandlePermissionState>;
  requestPermission?(
    descriptor?: FileSystemHandlePermissionDescriptor
  ): Promise<FileSystemHandlePermissionState>;
}

export interface ProjectFileWritableStream {
  write(data: Blob | BufferSource | string): Promise<void>;
  close(): Promise<void>;
}

export interface ProjectFileHandle extends ProjectFileSystemHandle {
  readonly kind: "file";
  getFile(): Promise<File>;
  createWritable(): Promise<ProjectFileWritableStream>;
}

export interface ProjectDirectoryHandle extends ProjectFileSystemHandle {
  readonly kind: "directory";
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean }
  ): Promise<ProjectDirectoryHandle>;
  getFileHandle(
    name: string,
    options?: { create?: boolean }
  ): Promise<ProjectFileHandle>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  entries?(): AsyncIterableIterator<[string, ProjectFileSystemHandle]>;
  values?(): AsyncIterableIterator<ProjectFileSystemHandle>;
}

export type DirectoryPicker = () => Promise<ProjectDirectoryHandle>;
