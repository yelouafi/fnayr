import {
  AssetManager,
  assetSlotKey,
  type SlotEntry,
} from "@fnayr/assets";
import type {
  ComponentRegistry,
  System,
  World,
} from "@fnayr/ecs";
import type {
  MaterialAssetRefData,
  MeshRendererData,
  ModelRendererData,
  TextureAssetRefData,
} from "./components";
import {
  isMaterialAsset,
  isMaterialAssetRefData,
  isStandardMaterialData,
  standardMaterialTextureSlots,
  type StandardMaterialTexturePath,
} from "./materials";

type SlotKeyParts = {
  entity: number;
  componentType: string;
};

const meshComponentType = "MeshRenderer";
const modelComponentType = "ModelRenderer";
const materialAssetPathRoot = "materialAsset";
const modelMaterialOverridePathRoot = [
  "asset",
  "options",
  "materialOverrides",
] as const;

function parseSlotKey(key: string): SlotKeyParts | undefined {
  const firstColon = key.indexOf(":");
  if (firstColon < 0) {
    return undefined;
  }
  const secondColon = key.indexOf(":", firstColon + 1);
  const entity = Number(key.substring(0, firstColon));
  if (!Number.isInteger(entity)) {
    return undefined;
  }
  return {
    entity,
    componentType:
      secondColon < 0
        ? key.substring(firstColon + 1)
        : key.substring(firstColon + 1, secondColon),
  };
}

function materialAssetTexturePath(dataKey: string): string[] {
  return [materialAssetPathRoot, dataKey];
}

function materialAssetTextureSlotKey(entity: number, dataKey: string): string {
  return assetSlotKey(
    entity,
    meshComponentType,
    materialAssetTexturePath(dataKey)
  );
}

function isMaterialSlot(slot: SlotEntry): boolean {
  return (
    slot.componentType === meshComponentType &&
    slot.type === "material" &&
    slot.pathKey === "material"
  );
}

function isMaterialAssetTextureSlot(slot: SlotEntry): boolean {
  return (
    slot.componentType === meshComponentType &&
    slot.path[0] === materialAssetPathRoot
  );
}

function getMaterialRef<R extends ComponentRegistry>(
  entity: number,
  world: World<R>
): MaterialAssetRefData | undefined {
  const data = world.getComponent(entity, meshComponentType as any) as
    | MeshRendererData
    | undefined;
  if (!data || !isMaterialAssetRefData(data.material)) {
    return undefined;
  }
  return data.material;
}

function materialRefMatchesSlot(
  ref: MaterialAssetRefData,
  slot: SlotEntry
): boolean {
  return ref.type === slot.type && ref.uri === slot.uri && ref.sub === slot.sub;
}

function modelMaterialOverridePath(target: string): string[] {
  return [...modelMaterialOverridePathRoot, target];
}

function modelMaterialOverrideSlotKey(entity: number, target: string): string {
  return assetSlotKey(
    entity,
    modelComponentType,
    modelMaterialOverridePath(target)
  );
}

function modelMaterialOverrideTexturePath(
  target: string,
  dataKey: string
): string[] {
  return [...modelMaterialOverridePathRoot, target, dataKey];
}

function modelMaterialOverrideTextureSlotKey(
  entity: number,
  target: string,
  dataKey: string
): string {
  return assetSlotKey(
    entity,
    modelComponentType,
    modelMaterialOverrideTexturePath(target, dataKey)
  );
}

function modelMaterialOverrideTexturePathKey(
  target: string,
  dataKey: string
): string {
  return `${modelMaterialOverridePathRoot.join(".")}.${target}.${dataKey}`;
}

function isModelMaterialOverrideSlot(slot: SlotEntry): boolean {
  return (
    slot.componentType === modelComponentType &&
    slot.path[0] === modelMaterialOverridePathRoot[0] &&
    slot.path[1] === modelMaterialOverridePathRoot[1] &&
    slot.path[2] === modelMaterialOverridePathRoot[2]
  );
}

function isModelMaterialOverrideTextureSlot(slot: SlotEntry): boolean {
  return (
    isModelMaterialOverrideSlot(slot) &&
    slot.type === "texture" &&
    typeof slot.path[3] === "string" &&
    typeof slot.path[4] === "string"
  );
}

function markSlotCleared(
  assetManager: AssetManager,
  slot: SlotEntry
): void {
  if (slot.status === "cleared") {
    return;
  }
  if (slot.key !== "") {
    assetManager.release(slot.key);
  }
  slot.key = "";
  slot.status = "cleared";
  slot.clearOnPending = true;
  slot.removeOnClear = true;
  slot.version++;
}

function requestMaterialRefSlot(
  entity: number,
  componentType: string,
  path: string[],
  ref: MaterialAssetRefData,
  assetManager: AssetManager,
  slots: Map<string, SlotEntry>
): void {
  const key = assetSlotKey(entity, componentType, path);
  const existing = slots.get(key);

  if (!ref.uri) {
    if (existing) {
      markSlotCleared(assetManager, existing);
    }
    return;
  }

  if (existing?.status === "cleared") {
    slots.delete(key);
  }

  const current = existing?.status === "cleared" ? undefined : existing;
  const hasLoader = assetManager.hasLoader(ref.type);
  const cacheKey = hasLoader ? AssetManager.cacheKey(ref.type, ref.uri) : "";

  if (!current) {
    if (!hasLoader) {
      console.warn(
        `No loader registered for asset type "${ref.type}" (entity ${entity}, component ${componentType})`
      );
      slots.set(key, {
        key: "",
        componentType,
        path: [...path],
        pathKey: path.join("."),
        type: ref.type,
        uri: ref.uri,
        options: ref.options,
        version: 0,
        sub: ref.sub,
        status: "failed",
        clearOnPending: false,
      });
      return;
    }

    const entry = assetManager.request(ref.type, ref.uri, ref.options);
    slots.set(key, {
      key: cacheKey,
      componentType,
      path: [...path],
      pathKey: path.join("."),
      type: ref.type,
      uri: ref.uri,
      options: ref.options,
      version: 0,
      sub: ref.sub,
      status: entry.status === "error" ? "failed" : "pending",
      clearOnPending: false,
    });
    return;
  }

  current.removeOnClear = false;

  if (cacheKey !== current.key) {
    if (current.key !== "") {
      assetManager.release(current.key);
    }
    const wasActive = current.status === "active";
    current.key = cacheKey;
    current.type = ref.type;
    current.uri = ref.uri;
    current.options = ref.options;
    current.sub = ref.sub;
    current.version++;
    current.clearOnPending = wasActive;

    if (!hasLoader) {
      console.warn(
        `No loader registered for asset type "${ref.type}" (entity ${entity}, component ${componentType})`
      );
      current.status = "failed";
      return;
    }

    const entry = assetManager.request(ref.type, ref.uri, ref.options);
    current.status = entry.status === "error" ? "failed" : "pending";
    return;
  }

  if (ref.sub !== current.sub) {
    current.sub = ref.sub;
    current.version++;
    if (current.status === "active") {
      current.status = "pending";
      current.clearOnPending = true;
    }
    return;
  }

  if (current.key !== "" && !assetManager.peek(current.key)) {
    assetManager.request(ref.type, ref.uri, ref.options);
    current.status = "pending";
    current.version++;
    current.clearOnPending = false;
  }
}

function clearMaterialAssetTextureSlots(
  entity: number,
  assetManager: AssetManager,
  slots: Map<string, SlotEntry>
): void {
  for (const { dataKey } of Object.values(standardMaterialTextureSlots)) {
    const slot = slots.get(materialAssetTextureSlotKey(entity, dataKey));
    if (slot) {
      markSlotCleared(assetManager, slot);
    }
  }
}

function requestMaterialAssetTextureSlot(
  entity: number,
  pathKey: StandardMaterialTexturePath,
  ref: TextureAssetRefData,
  assetManager: AssetManager,
  slots: Map<string, SlotEntry>
): void {
  const dataKey = standardMaterialTextureSlots[pathKey].dataKey;
  const key = materialAssetTextureSlotKey(entity, dataKey);
  const existing = slots.get(key);

  if (!ref.uri) {
    if (existing) {
      markSlotCleared(assetManager, existing);
    }
    return;
  }

  if (existing?.status === "cleared") {
    slots.delete(key);
  }

  const current = existing?.status === "cleared" ? undefined : existing;
  const hasLoader = assetManager.hasLoader(ref.type);
  const cacheKey = hasLoader ? AssetManager.cacheKey(ref.type, ref.uri) : "";

  if (!current) {
    if (!hasLoader) {
      console.warn(
        `No loader registered for asset type "${ref.type}" (entity ${entity}, component ${meshComponentType})`
      );
      slots.set(key, {
        key: "",
        componentType: meshComponentType,
        path: materialAssetTexturePath(dataKey),
        pathKey,
        type: ref.type,
        uri: ref.uri,
        options: ref.options,
        version: 0,
        sub: ref.sub,
        status: "failed",
        clearOnPending: false,
      });
      return;
    }

    const entry = assetManager.request(ref.type, ref.uri, ref.options);
    slots.set(key, {
      key: cacheKey,
      componentType: meshComponentType,
      path: materialAssetTexturePath(dataKey),
      pathKey,
      type: ref.type,
      uri: ref.uri,
      options: ref.options,
      version: 0,
      sub: ref.sub,
      status: entry.status === "error" ? "failed" : "pending",
      clearOnPending: false,
    });
    return;
  }

  current.removeOnClear = false;

  if (cacheKey !== current.key) {
    if (current.key !== "") {
      assetManager.release(current.key);
    }
    const wasActive = current.status === "active";
    current.key = cacheKey;
    current.type = ref.type;
    current.uri = ref.uri;
    current.options = ref.options;
    current.sub = ref.sub;
    current.version++;
    current.clearOnPending = wasActive;

    if (!hasLoader) {
      console.warn(
        `No loader registered for asset type "${ref.type}" (entity ${entity}, component ${meshComponentType})`
      );
      current.status = "failed";
      return;
    }

    const entry = assetManager.request(ref.type, ref.uri, ref.options);
    current.status = entry.status === "error" ? "failed" : "pending";
    return;
  }

  if (ref.sub !== current.sub) {
    current.sub = ref.sub;
    current.version++;
    if (current.status === "active") {
      current.status = "pending";
      current.clearOnPending = true;
    }
    return;
  }

  if (current.key !== "" && !assetManager.peek(current.key)) {
    assetManager.request(ref.type, ref.uri, ref.options);
    current.status = "pending";
    current.version++;
    current.clearOnPending = false;
  }
}

function requestModelMaterialOverrideTextureSlot(
  entity: number,
  target: string,
  dataKey: string,
  ref: TextureAssetRefData,
  assetManager: AssetManager,
  slots: Map<string, SlotEntry>
): void {
  const key = modelMaterialOverrideTextureSlotKey(entity, target, dataKey);
  const existing = slots.get(key);

  if (!ref.uri) {
    if (existing) {
      markSlotCleared(assetManager, existing);
    }
    return;
  }

  if (existing?.status === "cleared") {
    slots.delete(key);
  }

  const current = existing?.status === "cleared" ? undefined : existing;
  const hasLoader = assetManager.hasLoader(ref.type);
  const cacheKey = hasLoader ? AssetManager.cacheKey(ref.type, ref.uri) : "";

  if (!current) {
    if (!hasLoader) {
      console.warn(
        `No loader registered for asset type "${ref.type}" (entity ${entity}, component ${modelComponentType})`
      );
      slots.set(key, {
        key: "",
        componentType: modelComponentType,
        path: modelMaterialOverrideTexturePath(target, dataKey),
        pathKey: modelMaterialOverrideTexturePathKey(target, dataKey),
        type: ref.type,
        uri: ref.uri,
        options: ref.options,
        version: 0,
        sub: ref.sub,
        status: "failed",
        clearOnPending: false,
      });
      return;
    }

    const entry = assetManager.request(ref.type, ref.uri, ref.options);
    slots.set(key, {
      key: cacheKey,
      componentType: modelComponentType,
      path: modelMaterialOverrideTexturePath(target, dataKey),
      pathKey: modelMaterialOverrideTexturePathKey(target, dataKey),
      type: ref.type,
      uri: ref.uri,
      options: ref.options,
      version: 0,
      sub: ref.sub,
      status: entry.status === "error" ? "failed" : "pending",
      clearOnPending: false,
    });
    return;
  }

  current.removeOnClear = false;

  if (cacheKey !== current.key) {
    if (current.key !== "") {
      assetManager.release(current.key);
    }
    const wasActive = current.status === "active";
    current.key = cacheKey;
    current.type = ref.type;
    current.uri = ref.uri;
    current.options = ref.options;
    current.sub = ref.sub;
    current.version++;
    current.clearOnPending = wasActive;

    if (!hasLoader) {
      console.warn(
        `No loader registered for asset type "${ref.type}" (entity ${entity}, component ${modelComponentType})`
      );
      current.status = "failed";
      return;
    }

    const entry = assetManager.request(ref.type, ref.uri, ref.options);
    current.status = entry.status === "error" ? "failed" : "pending";
    return;
  }

  if (ref.sub !== current.sub) {
    current.sub = ref.sub;
    current.version++;
    if (current.status === "active") {
      current.status = "pending";
      current.clearOnPending = true;
    }
    return;
  }

  if (current.key !== "" && !assetManager.peek(current.key)) {
    assetManager.request(ref.type, ref.uri, ref.options);
    current.status = "pending";
    current.version++;
    current.clearOnPending = false;
  }
}

function syncMaterialAssetTextureSlots(
  entity: number,
  asset: unknown,
  assetManager: AssetManager,
  slots: Map<string, SlotEntry>
): void {
  if (!isMaterialAsset(asset)) {
    clearMaterialAssetTextureSlots(entity, assetManager, slots);
    return;
  }

  for (const [pathKey, textureSlot] of Object.entries(
    standardMaterialTextureSlots
  ) as [StandardMaterialTexturePath, (typeof standardMaterialTextureSlots)[StandardMaterialTexturePath]][]) {
    const ref = asset.material[textureSlot.dataKey];
    if (ref) {
      requestMaterialAssetTextureSlot(
        entity,
        pathKey,
        ref,
        assetManager,
        slots
      );
    } else {
      const slot = slots.get(
        materialAssetTextureSlotKey(entity, textureSlot.dataKey)
      );
      if (slot) {
        markSlotCleared(assetManager, slot);
      }
    }
  }
}

export function createMaterialAssetDependencySystem<
  R extends ComponentRegistry = ComponentRegistry,
>(
  assetManager: AssetManager,
  slots: Map<string, SlotEntry>
): System<R> {
  return (world) => {
    const entitiesWithMaterialSlots = new Set<number>();

    for (const [key, slot] of slots) {
      if (!isMaterialSlot(slot)) {
        continue;
      }
      const parsed = parseSlotKey(key);
      if (!parsed || parsed.componentType !== meshComponentType) {
        continue;
      }

      const entity = parsed.entity;
      entitiesWithMaterialSlots.add(entity);

      const ref = getMaterialRef(entity, world);
      const shouldClear =
        !world.isAlive(entity) ||
        !world.hasComponent(entity, meshComponentType as any) ||
        !ref ||
        !materialRefMatchesSlot(ref, slot) ||
        slot.status === "cleared" ||
        slot.clearOnPending;

      if (shouldClear) {
        clearMaterialAssetTextureSlots(entity, assetManager, slots);
        continue;
      }

      if (slot.key === "") {
        continue;
      }

      const entry = assetManager.peek(slot.key);
      if (entry?.status === "ready") {
        syncMaterialAssetTextureSlots(
          entity,
          entry.asset,
          assetManager,
          slots
        );
      }
    }

    for (const [key, slot] of slots) {
      if (!isMaterialAssetTextureSlot(slot)) {
        continue;
      }
      const parsed = parseSlotKey(key);
      if (!parsed || !entitiesWithMaterialSlots.has(parsed.entity)) {
        markSlotCleared(assetManager, slot);
      }
    }
  };
}

function syncModelMaterialOverrideSlotsForEntity<R extends ComponentRegistry>(
  entity: number,
  world: World<R>,
  assetManager: AssetManager,
  slots: Map<string, SlotEntry>
): void {
  const data = world.getComponent(entity, modelComponentType as any) as
    | ModelRendererData
    | undefined;
  const overrides = data?.asset.options?.materialOverrides;
  const desiredKeys = new Set<string>();
  const desiredTextureKeys = new Set<string>();

  function syncTextureRefs(
    target: string,
    material: unknown
  ): void {
    if (!isStandardMaterialData(material)) {
      return;
    }

    for (const { dataKey } of Object.values(standardMaterialTextureSlots)) {
      const ref = material[dataKey];
      if (!ref) {
        continue;
      }

      const key = modelMaterialOverrideTextureSlotKey(entity, target, dataKey);
      desiredTextureKeys.add(key);
      requestModelMaterialOverrideTextureSlot(
        entity,
        target,
        dataKey,
        ref,
        assetManager,
        slots
      );
    }
  }

  for (const [target, material] of Object.entries(overrides ?? {})) {
    if (isMaterialAssetRefData(material)) {
      const path = modelMaterialOverridePath(target);
      const key = modelMaterialOverrideSlotKey(entity, target);
      desiredKeys.add(key);
      requestMaterialRefSlot(
        entity,
        modelComponentType,
        path,
        material,
        assetManager,
        slots
      );

      const slot = slots.get(key);
      if (slot?.key) {
        const entry = assetManager.peek(slot.key);
        if (entry?.status === "ready" && isMaterialAsset(entry.asset)) {
          syncTextureRefs(target, entry.asset.material);
        }
      }
      continue;
    }

    syncTextureRefs(target, material);
  }

  for (const [key, slot] of slots) {
    if (!isModelMaterialOverrideSlot(slot)) {
      continue;
    }
    const parsed = parseSlotKey(key);
    if (
      parsed?.entity === entity &&
      slot.type === "material" &&
      !desiredKeys.has(key)
    ) {
      markSlotCleared(assetManager, slot);
    }
    if (
      parsed?.entity === entity &&
      isModelMaterialOverrideTextureSlot(slot) &&
      !desiredTextureKeys.has(key)
    ) {
      markSlotCleared(assetManager, slot);
    }
  }
}

export function createModelMaterialOverrideDependencySystem<
  R extends ComponentRegistry = ComponentRegistry,
>(
  assetManager: AssetManager,
  slots: Map<string, SlotEntry>
): System<R> {
  return (world) => {
    const dirty = new Set<number>();

    for (const entity of world.getAdded(modelComponentType as any)) {
      dirty.add(entity);
    }
    for (const entity of world.getUpdated(modelComponentType as any)) {
      dirty.add(entity);
    }
    for (const [key, slot] of slots) {
      if (!isModelMaterialOverrideSlot(slot) || slot.type !== "material") {
        continue;
      }
      const parsed = parseSlotKey(key);
      if (parsed) {
        dirty.add(parsed.entity);
      }
    }

    for (const entity of dirty) {
      syncModelMaterialOverrideSlotsForEntity(
        entity,
        world,
        assetManager,
        slots
      );
    }

    for (const entity of world.getRemoved(modelComponentType as any)) {
      for (const [key, slot] of slots) {
        if (!isModelMaterialOverrideSlot(slot)) {
          continue;
        }
        const parsed = parseSlotKey(key);
        if (parsed?.entity === entity) {
          markSlotCleared(assetManager, slot);
        }
      }
    }

    for (const [key, slot] of slots) {
      if (!isModelMaterialOverrideSlot(slot)) {
        continue;
      }
      const parsed = parseSlotKey(key);
      if (
        !parsed ||
        !world.isAlive(parsed.entity) ||
        !world.hasComponent(parsed.entity, modelComponentType as any)
      ) {
        markSlotCleared(assetManager, slot);
      }
    }
  };
}
