// WordDeck — srs.js
// Spaced-repetition scheduling. Pure functions only (no UI, no storage),
// so the logic is easy to test. Full SM-2 grading arrives in Milestone 5.

// A brand-new card: never reviewed, due right away.
export function newCard(now = Date.now()) {
  return { due: now, interval: 0, ease: 2.5, reps: 0, lapses: 0 };
}
