// WordDeck — backup.js
// Building and reading backup files. Pure functions only (no UI, no storage).
//
// A backup is one JSON file:
// {
//   "app": "WordDeck",
//   "format": 1,
//   "exportedAt": "2026-12-04T15:00:00.000Z",
//   "settings": { "newCardsPerDay": 20 },
//   "stats": { "reviewLog": { "2026-12-09": 14, ... } },   (added in Milestone 7)
//   "words": [ ...one record per word, exactly as stored... ]
// }

import { newCard } from './srs.js';
import { cleanLog } from './stats.js';

const APP = 'WordDeck';
const FORMAT = 1;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

const SOURCES = ['merriam-webster', 'wiktionary'];

export class BackupError extends Error {}

export function buildBackup(words, settings, now = Date.now(), reviewLog = {}) {
  return {
    app: APP,
    format: FORMAT,
    exportedAt: new Date(now).toISOString(),
    settings: { ...settings },
    stats: { reviewLog: { ...reviewLog } },
    words,
  };
}

// "worddeck-backup-2026-12-04.json" (local date)
export function backupFileName(now = Date.now()) {
  const d = new Date(now);
  const pad = (n) => String(n).padStart(2, '0');
  return `worddeck-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
}

// Read a backup file's text. Returns { words, settings, reviewLog, exportedAt, skipped }
// or throws a BackupError with a message that's safe to show.
// Every record is rebuilt field by field, so a damaged or hand-edited file
// can't put unexpected data into the deck.
export function parseBackup(text, now = Date.now()) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new BackupError('This file isn’t a WordDeck backup (it couldn’t be read).');
  }
  if (!data || data.app !== APP || !Array.isArray(data.words)) {
    throw new BackupError('This file isn’t a WordDeck backup.');
  }
  if (typeof data.format !== 'number' || data.format > FORMAT) {
    throw new BackupError('This backup was made by a newer version of WordDeck. Update the app and try again.');
  }

  const words = [];
  const seen = new Set();
  let skipped = 0;
  for (const raw of data.words) {
    const record = cleanRecord(raw, now);
    if (!record || seen.has(record.id)) { skipped += 1; continue; }
    seen.add(record.id);
    words.push(record);
  }

  const settings = {};
  const limit = data.settings && data.settings.newCardsPerDay;
  if (Number.isInteger(limit) && limit >= 0 && limit <= 999) settings.newCardsPerDay = limit;

  // Older backups have no stats; that's fine.
  const reviewLog = cleanLog(data.stats && data.stats.reviewLog);

  const exportedAt = Date.parse(data.exportedAt);
  return { words, settings, reviewLog, exportedAt: Number.isFinite(exportedAt) ? exportedAt : null, skipped };
}

// Combine a backup with what's already on the phone.
//   - Words only in the backup are added.
//   - Words in both: keep whichever copy was studied more recently,
//     so importing an old backup never undoes newer progress.
//   - Words only on the phone are left alone.
// Returns { toWrite, added, updated, kept }.
export function mergeWords(existing, incoming) {
  const byId = new Map(existing.map((r) => [r.id, r]));
  const toWrite = [];
  let added = 0, updated = 0, kept = 0;

  for (const record of incoming) {
    const current = byId.get(record.id);
    if (!current) {
      toWrite.push(record); added += 1;
    } else if (lastActivity(record) > lastActivity(current)) {
      toWrite.push(record); updated += 1;
    } else {
      kept += 1;
    }
  }
  return { toWrite, added, updated, kept };
}

// The most recent time the word was studied or edited (0 if never).
function lastActivity(record) {
  let latest = record.editedAt || 0;   // editing a card's text counts too
  for (const card of Object.values(record.cards || {})) {
    latest = Math.max(latest, card.lastReview || 0, card.introducedAt || 0);
  }
  return latest;
}

// ---------- Validation ----------

function cleanRecord(raw, now) {
  if (!raw || typeof raw !== 'object') return null;
  const word = text(raw.word);
  const definition = text(raw.definition);
  if (!word || !definition) return null;

  const record = {
    id: word.toLowerCase(),
    word,
    partOfSpeech: text(raw.partOfSpeech),
    definition,
    synonyms: Array.isArray(raw.synonyms)
      ? raw.synonyms.map(text).filter(Boolean).slice(0, 5)
      : [],
    addedAt: finite(raw.addedAt) ? raw.addedAt : now,
    lookupCount: Number.isInteger(raw.lookupCount) && raw.lookupCount > 0 ? raw.lookupCount : 1,
    cards: {
      forward: cleanCard(raw.cards && raw.cards.forward, now),
      reverse: cleanCard(raw.cards && raw.cards.reverse, now),
    },
  };
  if (finite(raw.editedAt)) record.editedAt = raw.editedAt;
  if (SOURCES.includes(raw.source)) record.source = raw.source;
  return record;
}

// A card with anything wrong in its schedule starts over as a new card.
function cleanCard(raw, now) {
  if (!raw || typeof raw !== 'object') return newCard(now);
  const { due, interval, ease, reps, lapses } = raw;
  const valid =
    finite(due) && finite(interval) && interval >= 0 && finite(ease) && ease > 0 &&
    Number.isInteger(reps) && reps >= 0 && Number.isInteger(lapses) && lapses >= 0;
  if (!valid) return newCard(now);

  const card = { due, interval, ease: Math.max(1.3, ease), reps, lapses };
  if (finite(raw.introducedAt)) card.introducedAt = raw.introducedAt;
  if (finite(raw.lastReview)) card.lastReview = raw.lastReview;
  return card;
}

function text(value) {
  return typeof value === 'string' ? value.trim().slice(0, 2000) : '';
}

function finite(n) {
  return typeof n === 'number' && Number.isFinite(n);
}
