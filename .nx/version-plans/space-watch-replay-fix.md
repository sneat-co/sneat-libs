---
__default__: patch
---

space-components: per-space watches stay open after a space switch (sneat-libs#226). `SpaceBaseComponent` now ends them with a new non-replaying `spaceIDSwitched$` instead of `spaceIDChanged$`, whose `shareReplay(1)` replayed the current ID and ended a newly added `takeUntil` watch at once. This covers `takeUntilSpaceIdChanged()`, the space record watch, `SpaceModuleBaseComponent`'s module record watch and `SpaceItemPageBaseComponent`'s item watch (an item page switched to another space and item never loaded the item). Subclasses that call `takeUntil(this.spaceIDChanged$)` themselves should use `takeUntilSpaceIdChanged()`.
