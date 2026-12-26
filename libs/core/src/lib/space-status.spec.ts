import { isSpaceArchived } from './space-status';

describe('isSpaceArchived', () => {
  it('is true only for the archived status', () => {
    expect(isSpaceArchived({ status: 'archived' })).toBe(true);
    expect(isSpaceArchived({ status: 'active' })).toBe(false);
  });

  it('treats a missing status or a missing space as not archived', () => {
    expect(isSpaceArchived({})).toBe(false);
    expect(isSpaceArchived(undefined)).toBe(false);
    expect(isSpaceArchived(null)).toBe(false);
  });
});
