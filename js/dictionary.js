// WordDeck — dictionary.js
// Talks to the Free Dictionary API and turns its answer into the simple
// shape the app uses. No UI code lives here.

const API_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const TIMEOUT_MS = 10000;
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

// Look up a word. Resolves to { word, partOfSpeech, definition, synonyms }
// or throws a LookupError. Pass `signal` to cancel (e.g. a newer search started).
export async function lookupWord(input, { signal } = {}) {
  const query = normalizeWord(input);
  if (!query) throw new LookupError('empty');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const cancel = () => controller.abort();
  if (signal) signal.addEventListener('abort', cancel, { once: true });

  try {
    const response = await fetch(API_URL + encodeURIComponent(query), {
      signal: controller.signal,
    });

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
