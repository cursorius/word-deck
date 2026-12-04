// WordDeck — srs.js
// Spaced-repetition scheduling (SM-2, Anki-style). Pure functions only:
// no UI, no storage, so the logic is easy to test.
//
// Milestone 4 has Again and Good. Hard and Easy arrive in Milestone 5.

const MINUTE = 60 * 1000;
const DAY_STARTS_AT_HOUR = 4;   // like Anki: a "day" rolls over at 4am, not midnight
const MIN_EASE = 1.3;

// A brand-new card: never reviewed, due right away.
export function newCard(now = Date.now()) {
  return { due: now, interval: 0, ease: 2.5, reps: 0, lapses: 0 };
}

// Return a NEW card object after answering. Never changes the one passed in.
//   grade: 'again' | 'good'
//   rng:   random number source (pass a fixed one in tests)
export function gradeCard(card, grade, now = Date.now(), rng = Math.random) {
  const next = { ...card };

  if (grade === 'again') {
    next.lapses += 1;
    next.reps = 0;
    next.interval = 0;                        // start over: next Good gives 1 day
    next.ease = Math.max(MIN_EASE, round2(card.ease - 0.2));
    next.due = now + 10 * MINUTE;
    return next;
  }

  if (grade === 'good') {
    let days;
    if (card.reps === 0) days = 1;
    else if (card.reps === 1) days = 3;
    else days = card.interval * card.ease;

    next.interval = fuzz(Math.max(1, Math.round(days)), rng);
    next.reps = card.reps + 1;
    next.due = startOfDayAfter(now, next.interval);
    return next;
  }

  throw new Error(`Unknown grade: ${grade}`);
}

// Is the card ready to review? `aheadMs` lets a card that's due in a few
// minutes (e.g. one you just pressed Again on) count as ready, like Anki.
export function isDue(card, now = Date.now(), aheadMs = 0) {
  return card.due <= now + aheadMs;
}

// ±5% random spread for intervals over 3 days, so cards added together
// don't all come due on the same day forever.
function fuzz(days, rng) {
  if (days <= 3) return days;
  return Math.max(1, Math.round(days * (0.95 + rng() * 0.1)));
}

// The moment `days` days from now that a new day starts (4am local time).
// Reviewing at 11pm with a 1-day interval -> due 4am the next morning,
// so it's ready when you wake up instead of at 11pm tomorrow.
export function startOfDayAfter(now, days) {
  const d = new Date(now - DAY_STARTS_AT_HOUR * 60 * MINUTE);  // which "Anki day" we're in
  d.setHours(DAY_STARTS_AT_HOUR, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

// ---------- Building a review session ----------

export const LEARN_AHEAD_MS = 20 * MINUTE;  // cards due within 20 min count as due now

// Which cards to review, in what order.
//   mode: 'forward' (word -> definition), 'reverse' (definition -> word), or 'mixed'
// Returns [{ id, direction, record }], shuffled.
// In Mixed mode a word appears at most once per session (one random direction),
// so seeing one side doesn't give away the answer to the other, like Anki's
// "bury siblings".
export function buildQueue(words, mode, now = Date.now(), rng = Math.random) {
  const directions = mode === 'mixed' ? ['forward', 'reverse'] : [mode];
  const queue = [];

  for (const record of words) {
    const due = directions.filter(
      (dir) => record.cards && record.cards[dir] && isDue(record.cards[dir], now, LEARN_AHEAD_MS)
    );
    if (!due.length) continue;
    const direction = due.length === 1 ? due[0] : due[Math.floor(rng() * due.length)];
    queue.push({ id: record.id, direction, record });
  }

  return shuffle(queue, rng);
}

function shuffle(items, rng) {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
