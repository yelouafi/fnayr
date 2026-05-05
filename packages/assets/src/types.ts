export type AssetStatus = "loading" | "ready" | "error";

export type AssetEntry = {
  status: AssetStatus;
  asset: unknown | undefined;
  error: Error | undefined;
  refCount: number;
};

export interface AssetLoader<T> {
  load(uri: string, options?: Record<string, unknown>): Promise<T>;
  dispose(asset: T): void;
}

export type AssetUriResolverContext = {
  type: string;
  options?: Record<string, unknown>;
};

export type AssetUriResolver = (
  uri: string,
  context?: AssetUriResolverContext
) => string | Promise<string>;
