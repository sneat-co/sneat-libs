import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EXCLUDED_PARENT_SPACE_IDS,
  EXCLUDED_PARENT_SPACE_IDS,
  isSpaceVisibleForParentFilter,
  provideExcludedParentSpaceIDs,
} from './space-visibility-filter';

describe('space-visibility-filter', () => {
  it('excludes committedme child Spaces by default while keeping ordinary spaces visible', () => {
    const excluded = TestBed.inject(EXCLUDED_PARENT_SPACE_IDS);
    expect(excluded).toEqual(DEFAULT_EXCLUDED_PARENT_SPACE_IDS);
    expect(
      isSpaceVisibleForParentFilter('committedme', {
        excludedParentSpaceIDs: excluded,
      }),
    ).toBe(false);
    expect(
      isSpaceVisibleForParentFilter(undefined, {
        excludedParentSpaceIDs: excluded,
      }),
    ).toBe(true);
    expect(
      isSpaceVisibleForParentFilter('acme-corp', {
        excludedParentSpaceIDs: excluded,
      }),
    ).toBe(true);
  });

  it('shows only matching child Spaces when parentSpaceID is explicitly requested', () => {
    expect(
      isSpaceVisibleForParentFilter('committedme', {
        parentSpaceID: 'committedme',
        excludedParentSpaceIDs: DEFAULT_EXCLUDED_PARENT_SPACE_IDS,
      }),
    ).toBe(true);
    expect(
      isSpaceVisibleForParentFilter('acme-corp', {
        parentSpaceID: 'committedme',
        excludedParentSpaceIDs: DEFAULT_EXCLUDED_PARENT_SPACE_IDS,
      }),
    ).toBe(false);
    expect(
      isSpaceVisibleForParentFilter(undefined, {
        parentSpaceID: 'committedme',
        excludedParentSpaceIDs: DEFAULT_EXCLUDED_PARENT_SPACE_IDS,
      }),
    ).toBe(false);
  });

  it('allows overriding EXCLUDED_PARENT_SPACE_IDS via provideExcludedParentSpaceIDs', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideExcludedParentSpaceIDs(['committedme', 'internal'])],
    });
    expect(TestBed.inject(EXCLUDED_PARENT_SPACE_IDS)).toEqual([
      'committedme',
      'internal',
    ]);
  });
});
