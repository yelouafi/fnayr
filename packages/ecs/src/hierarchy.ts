import type { EntityId, World, ComponentRegistry, ResourceRegistry } from "./types";

/**
 * Manages parent-child entity relationships for scene graph hierarchies.
 * Destroying a parent cascades destruction to all descendants.
 */
export class Hierarchy<
  R extends ComponentRegistry,
  Res extends ResourceRegistry = {},
> {
  private readonly world: World<R, Res>;
  private readonly parentOf = new Map<EntityId, EntityId>();
  private readonly childrenOf = new Map<EntityId, EntityId[]>();
  private readonly rootEntities: EntityId[] = [];
  private readonly unsubscribe: () => void;

  constructor(world: World<R, Res>) {
    this.world = world;

    // Register a destroy listener to cascade deletes and clean up hierarchy state.
    // The listener fires while the entity is still alive and components are accessible.
    this.unsubscribe = (world as any).onEntityDestroyed((entity: EntityId) => {
      this.onEntityDestroyed(entity);
    });
  }

  /**
   * Sets the parent of a child entity. Both must be alive.
   * Prevents cycles (child cannot be an ancestor of parent).
   * If the child already has a parent, it is reparented.
   */
  setParent(child: EntityId, parent: EntityId): void {
    this.moveToParentEnd(child, parent);
  }

  /**
   * Moves an entity to the end of a parent/root sibling list.
   */
  moveToParentEnd(child: EntityId, parent: EntityId | undefined): void {
    if (!this.world.isAlive(child)) {
      throw new Error(`Cannot set parent: child entity ${child} is not alive`);
    }
    if (parent !== undefined && !this.world.isAlive(parent)) {
      throw new Error(`Cannot set parent: parent entity ${parent} is not alive`);
    }
    if (child === parent) {
      throw new Error("Cannot set parent: entity cannot be its own parent");
    }
    if (parent !== undefined && this.isDescendantOf(parent, child)) {
      throw new Error("Cannot set parent: would create a cycle");
    }

    const oldParent = this.parentOf.get(child);
    if (oldParent === undefined || parent === undefined) {
      this.syncRootEntities();
    }

    this.detachFromCurrentParent(child);
    if (parent === undefined) {
      this.parentOf.delete(child);
      this.rootEntities.push(child);
      return;
    }

    this.parentOf.set(child, parent);
    const children = this.getMutableChildren(parent);
    children.push(child);
  }

  /**
   * Returns the parent of an entity, or undefined if it has no parent (root).
   */
  getParent(entity: EntityId): EntityId | undefined {
    return this.parentOf.get(entity);
  }

  /**
   * Returns the children of an entity as a readonly array.
   * Returns an empty array if the entity has no children.
   */
  getChildren(parent: EntityId): readonly EntityId[] {
    return this.childrenOf.get(parent) ?? [];
  }

  /**
   * Returns root entities in explicit sibling order.
   */
  getRoots(): readonly EntityId[] {
    return this.syncRootEntities();
  }

  /**
   * Moves an entity before a target sibling, adopting the target's parent.
   */
  insertBefore(entity: EntityId, target: EntityId): void {
    this.insertRelativeToTarget(entity, target, "before");
  }

  /**
   * Moves an entity after a target sibling, adopting the target's parent.
   */
  insertAfter(entity: EntityId, target: EntityId): void {
    this.insertRelativeToTarget(entity, target, "after");
  }

  /**
   * Removes the parent of an entity (orphans it).
   */
  removeParent(child: EntityId): void {
    const parent = this.parentOf.get(child);
    if (parent === undefined) {
      return;
    }
    this.moveToParentEnd(child, undefined);
  }

  /**
   * Returns true if `entity` is a descendant of `ancestor` (at any depth).
   */
  isDescendantOf(entity: EntityId, ancestor: EntityId): boolean {
    let current = this.parentOf.get(entity);
    while (current !== undefined) {
      if (current === ancestor) {
        return true;
      }
      current = this.parentOf.get(current);
    }
    return false;
  }

  /**
   * Called when an entity is destroyed. Cascades destruction to children
   * and removes the entity from its parent's children list.
   */
  private onEntityDestroyed(entity: EntityId): void {
    // Remove from parent's children list
    const parent = this.parentOf.get(entity);
    if (parent !== undefined) {
      this.parentOf.delete(entity);
      this.removeFromChildren(parent, entity);
    } else {
      this.removeFromRoots(entity);
    }

    // Cascade destroy to children (snapshot to avoid mutation during iteration)
    const children = this.childrenOf.get(entity);
    if (children) {
      const snapshot = children.slice();
      this.childrenOf.delete(entity);
      for (const child of snapshot) {
        // Clean up the child's parentOf entry before destroying
        // (destroyEntity will re-enter this listener for each child)
        this.parentOf.delete(child);
        this.world.destroyEntity(child);
      }
    }
  }

  private insertRelativeToTarget(
    entity: EntityId,
    target: EntityId,
    placement: "before" | "after"
  ): void {
    this.assertCanMoveRelativeToTarget(entity, target);

    const parent = this.parentOf.get(target);
    const siblings = this.getMutableSiblings(parent);
    this.detachFromCurrentParent(entity);

    if (parent === undefined) {
      this.parentOf.delete(entity);
    } else {
      this.parentOf.set(entity, parent);
    }

    const targetIndex = siblings.indexOf(target);
    if (targetIndex === -1) {
      throw new Error("Cannot reorder entity: target is not in sibling list");
    }
    siblings.splice(
      placement === "before" ? targetIndex : targetIndex + 1,
      0,
      entity
    );
  }

  private assertCanMoveRelativeToTarget(
    entity: EntityId,
    target: EntityId
  ): void {
    if (!this.world.isAlive(entity)) {
      throw new Error(`Cannot reorder entity: entity ${entity} is not alive`);
    }
    if (!this.world.isAlive(target)) {
      throw new Error(
        `Cannot reorder entity: target entity ${target} is not alive`
      );
    }
    if (entity === target) {
      throw new Error("Cannot reorder entity relative to itself");
    }

    const parent = this.parentOf.get(target);
    if (
      parent !== undefined &&
      (entity === parent || this.isDescendantOf(parent, entity))
    ) {
      throw new Error("Cannot reorder entity: would create a cycle");
    }
  }

  private getMutableSiblings(parent: EntityId | undefined): EntityId[] {
    if (parent === undefined) {
      return this.syncRootEntities();
    }
    return this.getMutableChildren(parent);
  }

  private getMutableChildren(parent: EntityId): EntityId[] {
    let children = this.childrenOf.get(parent);
    if (!children) {
      children = [];
      this.childrenOf.set(parent, children);
    }
    return children;
  }

  private detachFromCurrentParent(entity: EntityId): void {
    const oldParent = this.parentOf.get(entity);
    if (oldParent === undefined) {
      this.removeFromRoots(entity);
    } else {
      this.removeFromChildren(oldParent, entity);
    }
    this.parentOf.delete(entity);
  }

  private removeFromChildren(parent: EntityId, child: EntityId): void {
    const siblings = this.childrenOf.get(parent);
    if (!siblings) {
      return;
    }
    const index = siblings.indexOf(child);
    if (index !== -1) {
      siblings.splice(index, 1);
    }
    if (siblings.length === 0) {
      this.childrenOf.delete(parent);
    }
  }

  private removeFromRoots(entity: EntityId): void {
    const index = this.rootEntities.indexOf(entity);
    if (index !== -1) {
      this.rootEntities.splice(index, 1);
    }
  }

  private syncRootEntities(): EntityId[] {
    const parentless = new Set<EntityId>();
    const worldOrder: EntityId[] = [];

    for (const entity of this.world.entities()) {
      if (this.parentOf.get(entity) === undefined) {
        parentless.add(entity);
        worldOrder.push(entity);
      }
    }

    const seen = new Set<EntityId>();
    for (let index = 0; index < this.rootEntities.length; ) {
      const entity = this.rootEntities[index]!;
      if (!parentless.has(entity) || seen.has(entity)) {
        this.rootEntities.splice(index, 1);
        continue;
      }
      seen.add(entity);
      parentless.delete(entity);
      index += 1;
    }

    for (const entity of worldOrder) {
      if (parentless.has(entity)) {
        this.rootEntities.push(entity);
        parentless.delete(entity);
      }
    }

    return this.rootEntities;
  }
}
