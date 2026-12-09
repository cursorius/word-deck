// WordDeck — stats.js
// Small study stats: cards reviewed today and the daily streak.
//
// Every answer (Again, Hard, Good or Easy) adds 1 to today's count in a
// "review log" kept on the phone: { "2026-12-09": 14, "2026-12-08": 22, ... }.
// Days roll over at 4am, the same as the review schedule.

import { startOfToday } from './srs.js';

const LOG_KEY = 'worddeck:reviewLog';
const KEEP_DAYS = 400;   // older days are dropped; more than enough for a streak
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

// ---------- Pure helpers (easy to test) ----------

// The study day a moment belongs to, as "YYYY-MM-DD" (4am rollover).
export function dayKey(now = Date.now()) {
  const d = new Date(startOfToday(now));
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// The key for `days` study days before the one `now` is in.
function dayKeyBefore(now, days) {
  const d = new Date(startOfToday(now));
  d.setDate(d.getDate() - days);
  d.setHours(12);   // middle of the day, safely inside it whatever the clock change
  return dayKey(d.getTime());
}

export function countOnDay(log, now = Date.now()) {
  return log[dayKey(now)] || 0;
}

// Days in a row with at least one review, counting back from today.
// If you haven't reviewed yet today, yesterday's streak still counts:
// it only breaks once a whole day passes with no reviews.
export function streakFrom(log, now = Date.now()) {
  let start = log[dayKey(now)] ? 0 : 1;
  let streak = 0;
  while (log[dayKeyBefore(now, start + streak)] > 0) streak += 1;
  return streak;
}

// Add one review to the day `now` is in. Returns a new log.
export function addReview(log, now = Date.now()) {
  const key = dayKey(now);
  return prune({ ...log, [key]: (log[key] || 0) + 1 }, now);
}

// Combine two logs (e.g. from a backup): the higher count wins for each day.
export function mergeLogs(a, b, now = Date.now()) {
  const out = { ...a };
  for (const [key, n] of Object.entries(b)) out[key] = Math.max(out[key] || 0, n);
  return prune(out, now);
}

// Keep only well-formed entries: "YYYY-MM-DD" → whole number above 0.
export function cleanLog(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, n] of Object.entries(raw)) {
    if (DAY_KEY.test(key) && Number.isInteger(n) && n > 0 && n <= 100000) out[key] = n;
  }
  return out;
}

function prune(log, now) {
  const oldest = dayKeyBefore(now, KEEP_DAYS);
  const out = {};
  for (const [key, n] of Object.entries(log)) if (key >= oldest) out[key] = n;
  return out;
}

// ---------- Stored on the phone ----------

export function getReviewLog() {
  try {
    return cleanLog(JSON.parse(localStorage.getItem(LOG_KEY) || '{}'));
  } catch (e) {
    return {};
  }
}

export function setReviewLog(log) {
  try { localStorage.setItem(LOG_KEY, JSON.stringify(log)); } catch (e) { /* private mode etc. */ }
}

export function recordReview(now = Date.now()) {
  setReviewLog(addReview(getReviewLog(), now));
}

// { today, streak } for showing on screen.
export function getStats(now = Date.now()) {
  const log = getReviewLog();
  return { today: countOnDay(log, now), streak: streakFrom(log, now) };
}
