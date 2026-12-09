// WordDeck — prefs.js
// Small app preferences, stored on the phone with localStorage.
// (The deck itself lives in IndexedDB; see db.js.)

import { NEW_CARDS_PER_DAY } from './srs.js';

const LIMIT_KEY = 'worddeck:newCardsPerDay';
const BACKUP_KEY = 'worddeck:lastBackup';
const DAY = 24 * 60 * 60 * 1000;

export const LIMIT_MIN = 0;
export const LIMIT_MAX = 100;
export const LIMIT_STEP = 5;
export const BACKUP_REMINDER_DAYS = 7;

export function getNewCardsPerDay() {
  const n = Number.parseInt(read(LIMIT_KEY), 10);
  return Number.isInteger(n) && n >= LIMIT_MIN && n <= 999 ? n : NEW_CARDS_PER_DAY;
}

export function setNewCardsPerDay(n) {
  write(LIMIT_KEY, String(n));
}

export function getLastBackup() {
  const t = Number(read(BACKUP_KEY));
  return t > 0 ? t : null;
}

export function setLastBackup(t = Date.now()) {
  write(BACKUP_KEY, String(t));
}

// True if there's never been a backup, or the last one is over a week old.
export function backupIsStale(now = Date.now()) {
  const last = getLastBackup();
  return !last || now - last > BACKUP_REMINDER_DAYS * DAY;
}

// "never", "today", "yesterday", "9 days ago"
export function describeLastBackup(now = Date.now()) {
  const last = getLastBackup();
  if (!last) return 'never';
  const days = Math.floor((startOfLocalDay(now) - startOfLocalDay(last)) / DAY + 0.5);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

// Merriam-Webster API keys. Kept only on this phone: never in the code
// on GitHub, and never in backups.
const MW_LEARNERS_KEY = 'worddeck:mwLearnersKey';
const MW_THESAURUS_KEY = 'worddeck:mwThesaurusKey';

export function getMWKeys() {
  return {
    learners: (read(MW_LEARNERS_KEY) || '').trim(),
    thesaurus: (read(MW_THESAURUS_KEY) || '').trim(),
  };
}

export function setMWKeys({ learners, thesaurus }) {
  write(MW_LEARNERS_KEY, String(learners || '').trim());
  write(MW_THESAURUS_KEY, String(thesaurus || '').trim());
}

function startOfLocalDay(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function read(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}

function write(key, value) {
  try { localStorage.setItem(key, value); } catch (e) { /* private mode etc. */ }
}
