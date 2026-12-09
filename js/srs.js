// WordDeck — srs.js
// Spaced-repetition scheduling (SM-2, Anki-style). Pure functions only:
// no UI, no storage, so the logic is easy to test.

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const DAY_STARTS_AT_HOUR = 4;   // like Anki: a "day" rolls over at 4am, not midnight
const MIN_EASE = 1.3;
const AGAIN_DELAY = 10 * MINUTE;

export const NEW_CARDS_PER_DAY = 20;        // becomes a setting in Milestone 6
export const LEARN_AHEAD_MS = 20 * MINUTE;  // cards due within 20 min count as due now
export const GRADES = ['again', 'hard', 'good', 'easy'];

// ---------- Cards ----------

// A brand-new card: never reviewed, due right away.
export function newCard(now = Date.now()) {
  return { due: now, interval: 0, ease: 2.5, reps: 0, lapses: 0 };
}

// "New" = never answered. (Cards answered before Milestone 5 have no
// introducedAt, but their reps/lapses show they've been seen.)
export function isNewCard(card) {
  return !card.introducedAt && card.reps === 0 && card.lapses === 0;
}

// Is the card ready to review? `aheadMs` lets a card that's due in a few
// minutes (e.g. one you just pressed Again on) count as ready, like Anki.
export function isDue(card, now = Date.now(), aheadMs = 0) {
  return card.due <= now + aheadMs;
}

// ---------- Grading ----------

// Days until the next review for each answer, before fuzz.
//   Hard: interval × 1.2 (at least 1 day)
//   Good: 1 day, then 3 days, then interval × ease
//   Easy: Good × 1.3, and always at least a day longer than Good
function baseDays(card, grade) {
  const good =
    card.reps === 0 ? 1 :
    card.reps === 1 ? 3 :
    card.interval * card.ease;
  const goodDays = Math.max(1, Math.round(good));

  if (grade === 'hard') return Math.max(1, Math.round(card.interval * 1.2));
  if (grade === 'good') return goodDays;
  if (grade === 'easy') return Math.max(goodDays + 1, Math.round(good * 1.3));
  throw new Error(`Unknown grade: ${grade}`);
}

// Return a NEW card object after answering. Never changes the one passed in.
//   grade: 'again' | 'hard' | 'good' | 'easy'
//   rng:   random number source (pass a fixed one in tests)
export function gradeCard(card, grade, now = Date.now(), rng = Math.random) {
  const next = { ...card, lastReview: now };
  if (isNewCard(card)) next.introducedAt = now;  // counts toward today's new-card limit

  if (grade === 'again') {
    next.lapses += 1;
    next.reps = 0;
    next.interval = 0;                        // start over: next Good gives 1 day
    next.ease = Math.max(MIN_EASE, round2(card.ease - 0.2));
    next.due = now + AGAIN_DELAY;
    return next;
  }

  next.interval = fuzz(baseDays(card, grade), rng);
  next.reps = card.reps + 1;
  next.due = startOfDayAfter(now, next.interval);
  if (grade === 'hard') next.ease = Math.max(MIN_EASE, round2(card.ease - 0.15));
  if (grade === 'easy') next.ease = round2(card.ease + 0.15);
  return next;
}

// The labels shown under each button, e.g. { again: '10m', good: '3d', ... }.
// Shown without fuzz, so the real interval can differ by up to 5%.
export function previewIntervals(card) {
  return {
    again: '10m',
    hard: formatInterval(baseDays(card, 'hard')),
    good: formatInterval(baseDays(card, 'good')),
    easy: formatInterval(baseDays(card, 'easy')),
  };
}

// 3 -> "3d", 45 -> "1.5mo", 400 -> "1.1y"
export function formatInterval(days) {
  if (days < 30) return `${days}d`;
  if (days < 365) return `${trim1(days / 30)}mo`;
  return `${trim1(days / 365)}y`;
}

// ±5% random spread for intervals over 3 days, so cards added together
// don't all come due on the same day forever.
function fuzz(days, rng) {
  if (days <= 3) return days;
  return Math.max(1, Math.round(days * (0.95 + rng() * 0.1)));
}

// ---------- Days ----------

// The moment `days` days from now that a new day starts (4am local time).
// Reviewing at 11pm with a 1-day interval -> due 4am the next morning,
// so it's ready when you wake up instead of at 11pm tomorrow.
export function startOfDayAfter(now, days) {
  const d = new Date(now - DAY_STARTS_AT_HOUR * 60 * MINUTE);  // which "Anki day" we're in
  d.setHours(DAY_STARTS_AT_HOUR, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

export function startOfToday(now = Date.now()) {
  return startOfDayAfter(now, 0);
}

// How many cards were seen for the first time today (both directions count).
export function countNewToday(words, now = Date.now()) {
  const today = startOfToday(now);
  let count = 0;
  for (const record of words) {
    for (const card of Object.values(record.cards || {})) {
      if (card.introducedAt && card.introducedAt >= today) count += 1;
    }
  }
  return count;
}

// ---------- Building a review session ----------

// Which cards to review, in what order.
//   mode: 'forward' (word -> definition), 'reverse' (definition -> word), or 'mixed'
// Returns { cards: [{ id, direction, record, isNew }], newHeldBack }.
//   - All due cards you've seen before are included.
//   - New cards are added oldest-first, up to the daily limit (minus any
//     already started today). newHeldBack = new cards waiting for tomorrow.
//   - In Mixed mode a word appears at most once per session (one random
//     direction), so one side doesn't give away the other ("bury siblings").
export function buildQueue(words, mode, now = Date.now(), rng = Math.random,
                           { newLimit = NEW_CARDS_PER_DAY } = {}) {
  const directions = mode === 'mixed' ? ['forward', 'reverse'] : [mode];
  const reviews = [];
  const fresh = [];

  for (const record of words) {
    const due = directions.filter(
      (dir) => record.cards && record.cards[dir] && isDue(record.cards[dir], now, LEARN_AHEAD_MS)
    );
    if (!due.length) continue;
    const direction = due.length === 1 ? due[0] : due[Math.floor(rng() * due.length)];
    const isNew = isNewCard(record.cards[direction]);
    (isNew ? fresh : reviews).push({ id: record.id, direction, record, isNew });
  }

  const allowed = Math.max(0, newLimit - countNewToday(words, now));
  fresh.sort((a, b) => a.record.addedAt - b.record.addedAt);
  const taken = fresh.slice(0, allowed);

  return {
    cards: shuffle(reviews.concat(taken), rng),
    newHeldBack: fresh.length - taken.length,
  };
}

function shuffle(items, rng) {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- Deck status ----------

// A short status for the Deck list, looking at both directions:
//   { kind: 'new' | 'due' | 'later', label: 'New' | 'Due' | 'Later today' | 'Tomorrow' | 'In 5d' }
export function deckStatus(record, now = Date.now()) {
  const cards = Object.values(record.cards || {});
  if (!cards.length) return { kind: 'later', label: '' };
  if (cards.every(isNewCard)) return { kind: 'new', label: 'New' };
  if (cards.some((c) => isDue(c, now))) return { kind: 'due', label: 'Due' };
  return dueLabel(Math.min(...cards.map((c) => c.due)), now);
}

// The same status for one card (one direction).
export function cardStatus(card, now = Date.now()) {
  if (isNewCard(card)) return { kind: 'new', label: 'New' };
  if (isDue(card, now)) return { kind: 'due', label: 'Due' };
  return dueLabel(card.due, now);
}

function dueLabel(due, now) {
  const days = Math.round((startOfToday(due) - startOfToday(now)) / DAY);
  if (days <= 0) return { kind: 'later', label: 'Later today' };
  if (days === 1) return { kind: 'later', label: 'Tomorrow' };
  return { kind: 'later', label: `In ${formatInterval(days)}` };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function trim1(n) {
  return String(Math.round(n * 10) / 10);
}
