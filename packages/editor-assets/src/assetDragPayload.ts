export const FNAYR_ASSET_MIME = "application/x-fnayr-asset";

export type DraggedAssetPayload = {
  path?: string;
  uri?: string;
  sub?: string;
  label?: string;
  type?: string | null;
};

function basename(value: string): string {
  const withoutHash = value.split("#", 1)[0] ?? value;
  const withoutScheme = withoutHash.includes(":")
    ? withoutHash.slice(withoutHash.lastIndexOf(":") + 1)
    : withoutHash;
  return withoutScheme.split("/").pop() ?? withoutScheme;
}

function stripExtension(value: string): string {
  const dot = value.lastIndexOf(".");
  return dot > 0 ? value.slice(0, dot) : value;
}

export function parseDraggedAssetPayload(
  raw: string
): DraggedAssetPayload | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    return {
      path: typeof record.path === "string" ? record.path : undefined,
      uri: typeof record.uri === "string" ? record.uri : undefined,
      sub: typeof record.sub === "string" ? record.sub : undefined,
      label: typeof record.label === "string" ? record.label : undefined,
      type:
        typeof record.type === "string" || record.type === null
          ? record.type
          : undefined,
    };
  } catch {
    return null;
  }
}

export function droppedAssetEntityName(
  payload: Pick<DraggedAssetPayload, "path" | "uri" | "label">,
  fallback = "Imported Asset"
): string {
  const label = payload.label?.trim();
  if (label) {
    return label;
  }

  const source = payload.path?.trim() || payload.uri?.trim();
  if (!source) {
    return fallback;
  }

  const name = stripExtension(basename(source)).trim();
  return name || fallback;
}
