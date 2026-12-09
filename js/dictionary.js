// WordDeck — dictionary.js
// Looks words up and turns the answer into the simple shape the app uses.
// No UI code lives here.
//
// With Merriam-Webster keys (Settings), definitions come from their
// Learner's Dictionary and synonyms from their Thesaurus (merriam.js).
// Without keys, or when Merriam-Webster doesn't have the word, it falls
// back to the Free Dictionary API (which draws on Wiktionary).

import { fetchMW, parseLearners, parseThesaurus } from './merriam.js';

const API_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const TIMEOUT_MS = 12000;
const MAX_SYNONYMS = 5;

// One error type with a `kind` the screen can turn into a friendly message:
// 'empty' | 'not-found' | 'offline' | 'network' | 'timeout' | 'server' | 'cancelled'
export class LookupError extends Error {
  constructor(kind) {
    super(kind);
    this.name = 'LookupError';
    this.kind = kind;
  }
}

// "  Serendipity " -> "serendipity"
export function normalizeWord(input) {
  return String(input ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

// Look up a word. Resolves to
//   { word, partOfSpeech, definition, synonyms, source, notice }
// where source is 'merriam-webster' or 'wiktionary', and notice (only when
// falling back) says why: 'mw-not-found' | 'mw-bad-key' | 'mw-unavailable'.
// Throws a LookupError. Pass `signal` to cancel (e.g. a newer search started).
// `keys` = { learners, thesaurus } Merriam-Webster API keys (may be empty).
export async function lookupWord(input, { signal, keys = {} } = {}) {
  const query = normalizeWord(input);
  if (!query) throw new LookupError('empty');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const cancel = () => controller.abort();
  if (signal) signal.addEventListener('abort', cancel, { once: true });

  try {
    let notice = '';
    if (keys.learners) {
      try {
        const mw = await lookupMerriamWebster(query, keys, controller.signal);
        if (mw) return { ...mw, source: 'merriam-webster', notice: '' };
        notice = 'mw-not-found';
      } catch (err) {
        if (controller.signal.aborted) throw err;  // cancelled or timed out
        notice = err.kind === 'bad-key' ? 'mw-bad-key' : 'mw-unavailable';
      }
    }
    const entry = await lookupWiktionary(query, controller.signal);
    return { ...entry, source: 'wiktionary', notice };
  } catch (err) {
    if (err instanceof LookupError) throw err;
    if (signal && signal.aborted) throw new LookupError('cancelled');
    if (controller.signal.aborted) throw new LookupError('timeout');
    throw new LookupError(navigator.onLine === false ? 'offline' : 'network');
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', cancel);
  }
}

// Merriam-Webster: definition from Learner's, synonyms from the Thesaurus
// (both asked at the same time). Resolves to null if Learner's doesn't
// have the word. A Thesaurus problem just means no synonyms.
async function lookupMerriamWebster(query, keys, signal) {
  const thesaurus = keys.thesaurus
    ? fetchMW('thesaurus', query, keys.thesaurus, signal).catch(() => [])
    : Promise.resolve([]);
  const learners = await fetchMW('learners', query, keys.learners, signal);
  const entry = parseLearners(learners, query);
  if (!entry) return null;
  const synonyms = parseThesaurus(await thesaurus, entry.word, entry.partOfSpeech);
  return { ...entry, synonyms };
}

// Free Dictionary API (Wiktionary).
async function lookupWiktionary(query, signal) {
  const response = await fetch(API_URL + encodeURIComponent(query), { signal });

  if (response.status === 404) throw new LookupError('not-found');
  if (!response.ok) throw new LookupError('server');

  let data;
  try {
    data = await response.json();
  } catch (e) {
    throw new LookupError('server');
  }

  const entry = parseEntries(data, query);
  if (!entry) throw new LookupError('not-found');
  return entry;
}

// Check Merriam-Webster keys (Settings). Looks up one common word with each.
// Resolves to { learners, thesaurus }, each 'ok' | 'bad-key' | 'network' | 'server' | 'missing'.
export async function checkKeys(keys) {
  const check = async (reference, key) => {
    if (!key) return 'missing';
    try {
      await fetchMW(reference, 'test', key, AbortSignal.timeout ? AbortSignal.timeout(TIMEOUT_MS) : undefined);
      return 'ok';
    } catch (err) {
      return err.kind || 'network';
    }
  };
  const [learners, thesaurus] = await Promise.all([
    check('learners', keys.learners),
    check('thesaurus', keys.thesaurus),
  ]);
  return { learners, thesaurus };
}

// Pick the main definition: the first definition of the first meaning,
// skipping definitions that just repeat the word (e.g. run -> "To run.").
// If every definition is a repeat, use the first one anyway.
// Returns null if the response has no usable definition.
export function parseEntries(data, query = '') {
  if (!Array.isArray(data)) return null;

  let fallback = null;

  for (const entry of data) {
    const meanings = Array.isArray(entry && entry.meanings) ? entry.meanings : [];
    const word = (entry && typeof entry.word === 'string' && entry.word.trim()) || query;

    for (const meaning of meanings) {
      const definitions = Array.isArray(meaning && meaning.definitions) ? meaning.definitions : [];
      const usable = definitions.filter(
        (d) => d && typeof d.definition === 'string' && d.definition.trim()
      );
      if (!usable.length) continue;

      const build = (d) => ({
        word,
        partOfSpeech: typeof meaning.partOfSpeech === 'string' ? meaning.partOfSpeech : '',
        definition: d.definition.trim(),
        synonyms: collectSynonyms(meaning, definitions, word),
      });

      const good = usable.find((d) => !isRepeatOfWord(d.definition, word));
      if (good) return build(good);
      if (!fallback) fallback = build(usable[0]);
    }
  }
  return fallback;
}

// True if a definition says nothing beyond the word itself:
// "To run.", "A run", "run" for the word "run".
export function isRepeatOfWord(definition, word) {
  const simplify = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, '').trim();
  const def = simplify(definition).replace(/^(to|a|an|the)\s+/, '');
  return def === simplify(word);
}

// Synonyms from the meaning first, then from each of its definitions.
// Deduped (ignoring case), never the word itself, at most MAX_SYNONYMS.
function collectSynonyms(meaning, definitions, word) {
  const candidates = [
    ...(Array.isArray(meaning.synonyms) ? meaning.synonyms : []),
    ...definitions.flatMap((d) => (d && Array.isArray(d.synonyms) ? d.synonyms : [])),
  ];

  const seen = new Set([word.toLowerCase()]);
  const result = [];
  for (const s of candidates) {
    if (typeof s !== 'string') continue;
    const clean = s.trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length === MAX_SYNONYMS) break;
  }
  return result;
}
