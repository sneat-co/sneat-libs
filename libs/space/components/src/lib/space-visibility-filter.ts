import { InjectionToken, Provider } from '@angular/core';

/**
 * Product-owned parent Space IDs whose child Spaces are managed inside their
 * dedicated product app (e.g. CommittedMe group/1:1 Spaces under `committedme`)
 * and should not pollute generic Sneat space switchers by default.
 */
export const DEFAULT_EXCLUDED_PARENT_SPACE_IDS: readonly string[] = [
  'committedme',
];

export const EXCLUDED_PARENT_SPACE_IDS = new InjectionToken<readonly string[]>(
  'EXCLUDED_PARENT_SPACE_IDS',
  {
    providedIn: 'root',
    factory: () => DEFAULT_EXCLUDED_PARENT_SPACE_IDS,
  },
);

export function provideExcludedParentSpaceIDs(
  ids: readonly string[],
): Provider {
  return {
    provide: EXCLUDED_PARENT_SPACE_IDS,
    useValue: [...ids],
  };
}

export interface SpaceParentFilterOptions {
  /** When set, only child Spaces belonging to this parent Space are visible. */
  readonly parentSpaceID?: string;
  /** Parent Space IDs to exclude when `parentSpaceID` is not explicitly set. */
  readonly excludedParentSpaceIDs?: readonly string[];
}

export function isSpaceVisibleForParentFilter(
  spaceParentID: string | undefined,
  options: SpaceParentFilterOptions,
): boolean {
  if (options.parentSpaceID) {
    return spaceParentID === options.parentSpaceID;
  }
  if (
    spaceParentID &&
    options.excludedParentSpaceIDs?.includes(spaceParentID)
  ) {
    return false;
  }
  return true;
}
