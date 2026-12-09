// WordDeck — merriam.js
// Merriam-Webster's Learner's Dictionary (definitions) and Collegiate
// Thesaurus (synonyms). Free for personal use with your own API keys,
// which are typed into Settings and stored only on this phone.
//
// Docs: https://dictionaryapi.com/products/json
// The parse functions are pure (no network), so they're easy to test.

const BASE = 'https://www.dictionaryapi.com/api/v3/references/';
const MAX_SYNONYMS = 5;

// Same error shape as dictionary.js. Extra kind here: 'bad-key'.
export class MWError extends Error {
  constructor(kind) {
    super(kind);
    this.name = 'MWError';
    this.kind = kind;   // 'bad-key' | 'not-found' | 'server' | 'network'
  }
}

// Fetch one reference ('learners' or 'thesaurus'). Resolves to the parsed
// JSON array. A wrong key comes back as plain text ("Invalid API key..."),
// not an error status, so the body is checked.
export async function fetchMW(reference, word, key, signal) {
  const url = `${BASE}${reference}/json/${encodeURIComponent(word)}?key=${encodeURIComponent(key)}`;
  let response;
  try {
    response = await fetch(url, { signal });
  } catch (err) {
    if (signal && signal.aborted) throw err;   // let the caller see the cancel
    throw new MWError('network');
  }
  const text = await response.text().catch(() => '');
  if (!response.ok) throw new MWError(/key/i.test(text) ? 'bad-key' : 'server');
  try {
    const data = JSON.parse(text);
    if (!Array.isArray(data)) throw new Error('not an array');
    return data;
  } catch (e) {
    throw new MWError(/key/i.test(text) ? 'bad-key' : 'server');
  }
}

// ---------- Learner's Dictionary ----------

// Turn a Learner's response into { word, partOfSpeech, definition }, or null.
// When the word isn't found, the API returns spelling suggestions (plain
// strings) instead of entries, so those count as "not found".
export function parseLearners(data, query) {
  const entries = (Array.isArray(data) ? data : []).filter(isEntry);
  if (!entries.length) return null;
  const q = query.toLowerCase();

  // Prefer an entry whose headword is the word itself ("pernicious"),
  // then one that lists it as a form ("ran" -> "run").
  const exact = entries.filter((e) => headword(e).toLowerCase() === q);
  const forms = entries.filter((e) => (e.meta.stems || []).some((s) => String(s).toLowerCase() === q));
  const ordered = [...exact, ...forms, ...entries];

  for (const entry of ordered) {
    const definition = pickDefinition(entry);
    if (!definition) continue;
    return {
      word: headword(entry) || query,
      partOfSpeech: cleanText(entry.fl || ''),
      definition,
    };
  }

  // Only cross-reference entries (e.g. "ran": "past tense of run").
  for (const entry of ordered) {
    const xref = crossReference(entry);
    if (xref) return { word: headword(entry) || query, partOfSpeech: cleanText(entry.fl || ''), definition: capitalize(xref) };
  }
  return null;
}

function isEntry(e) {
  return e && typeof e === 'object' && e.meta && typeof e.meta === 'object';
}

// "per*ni*cious" -> "pernicious". Falls back to the id ("wind:2" -> "wind").
function headword(entry) {
  const hw = entry.hwi && typeof entry.hwi.hw === 'string' ? entry.hwi.hw : '';
  const fromId = typeof entry.meta.id === 'string' ? entry.meta.id.replace(/:\d+$/, '') : '';
  return cleanText(hw.replace(/\*/g, '')) || cleanText(fromId);
}

// The first short definition, skipping ones that just repeat the word.
function pickDefinition(entry) {
  const word = headword(entry);
  const candidates = [
    ...(Array.isArray(entry.shortdef) ? entry.shortdef : []),
    ...appShortdefs(entry),
  ].map((d) => cleanText(String(d))).filter(Boolean);
  return capitalize(candidates.find((d) => !repeats(d, word)) || candidates[0] || '');
}

// Merriam-Webster definitions start lowercase; cards read better capitalized.
function capitalize(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function appShortdefs(entry) {
  const app = entry.meta['app-shortdef'];
  const list = Array.isArray(app) ? app : app ? [app] : [];
  return list.flatMap((a) => (a && Array.isArray(a.def) ? a.def : []));
}

function crossReference(entry) {
  if (!Array.isArray(entry.cxs) || !entry.cxs.length) return '';
  const cx = entry.cxs[0];
  const target = Array.isArray(cx.cxtis) && cx.cxtis[0] ? cx.cxtis[0].cxt : '';
  return cleanText(`${cx.cxl || ''} ${target || ''}`);
}

function repeats(definition, word) {
  const simplify = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, '').trim();
  return simplify(definition).replace(/^(to|a|an|the)\s+/, '') === simplify(word);
}

// ---------- Thesaurus ----------

// Synonyms for the word, preferring the entry with the same part of speech.
// Up to 5, deduped, never the word itself. Returns [] if none.
export function parseThesaurus(data, word, partOfSpeech = '') {
  const entries = (Array.isArray(data) ? data : []).filter(isEntry);
  const w = word.toLowerCase();
  const pos = partOfSpeech.toLowerCase();
  const same = (e) => headword(e).toLowerCase() === w;

  const ordered = [
    ...entries.filter((e) => same(e) && String(e.fl || '').toLowerCase() === pos),
    ...entries.filter((e) => same(e)),
  ];

  const seen = new Set([w]);
  const result = [];
  for (const entry of ordered) {
    for (const group of entry.meta.syns || []) {
      for (const s of Array.isArray(group) ? group : []) {
        const clean = cleanText(String(s));
        if (!clean || seen.has(clean.toLowerCase())) continue;
        seen.add(clean.toLowerCase());
        result.push(clean);
        if (result.length === MAX_SYNONYMS) return result;
      }
    }
    if (result.length) return result;   // one entry's synonyms are enough
  }
  return result;
}

// ---------- Text markup ----------

// Merriam-Webster marks up text with tokens like {bc}, {it}…{/it},
// {sx|word||1}, {a_link|word}. Turn them into plain text.
export function cleanText(text) {
  return String(text)
    .replace(/\{bc\}/g, ': ')
    .replace(/\{ldquo\}/g, '“')
    .replace(/\{rdquo\}/g, '”')
    .replace(/\{p_br\}/g, ' ')
    // Linking tokens: keep the word they point to ({sx|redhead||1} -> redhead).
    .replace(/\{(?:sx|a_link|d_link|i_link|et_link|mat|dxt)\|([^|}]*)[^}]*\}/g, '$1')
    // Any other token ({it}, {/it}, {wi}, {b}, {dx}...) is dropped, text kept.
    .replace(/\{[^}]*\}/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^\s*:\s*/, '')   // a definition that starts with the bold colon
    .trim();
}
