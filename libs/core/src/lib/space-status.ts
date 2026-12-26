/** Lifecycle status of a Space, kept in its record and in each member's brief of it. */
export type SpaceStatus = 'active' | 'archived';

/**
 * Whether a Space, given its record or a brief of it, is archived. Records
 * written before the status existed have none and are active.
 *
 * Lists and automatic choices of a user's Spaces leave archived ones out;
 * members can still open an archived Space, so that it can be restored.
 */
export function isSpaceArchived(
  space: { readonly status?: SpaceStatus } | null | undefined,
): boolean {
  return space?.status === 'archived';
}
