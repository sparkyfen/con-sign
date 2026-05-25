/**
 * Feature flags. Flip + redeploy to toggle — kept in source (not env
 * vars) because we control deploys and a one-line diff is the clearest
 * historical record of when a feature went on or off.
 *
 * A disabled feature's routes are simply not mounted (see `index.ts`),
 * so the paths 404 as if they never existed. The code, schema, and
 * tests stay intact; re-enabling is flipping the flag back to `true`.
 */
export const FEATURES = {
  /**
   * Roommate-to-roommate notes (pinned blob + transient feed).
   *
   * Disabled 2026-05-24 pending a rethink. Furcon roommates almost
   * always already share a Telegram group chat, which makes the
   * transient feed redundant (and a feed-notification DM would be
   * noise on top of the chat). Only the pinned-note half is
   * differentiated — a persistent "shared facts" surface (Wi-Fi,
   * allergies, breakfast) that a group chat handles badly. When we
   * revisit, the likely shape is pinned-note-only. Backend (migration
   * 0010, routes/notes.ts, shared schemas, tests) is retained so
   * re-surfacing is a one-line flip. See PLAN.md.
   */
  notes: false,
} as const;
