// WordDeck — lookup.js
// The Look Up screen: search field, loading state, result card, errors.

import { lookupWord, normalizeWord } from './dictionary.js';
import { noteLookup, addWord, requestPersistentStorage } from './db.js';
import { getMWKeys } from './prefs.js';

const form = document.getElementById('lookup-form');
const input = document.getElementById('lookup-input');
const clearButton = document.getElementById('lookup-clear');
const output = document.getElementById('lookup-output');

let inFlight = null;     // AbortController for the current search
let lastQuery = '';      // used by "Try Again"
let state = 'idle';      // 'idle' | 'loading' | 'result' | 'error'

const ICONS = {
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
  notFound: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M8 13c1.5-1.5 3.5-1.5 5 0"/><path d="M8.5 9h.01M12.5 9h.01"/>',
  offline: '<path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0"/><path d="M12 19h.01"/><path d="M3 3l18 18"/>',
  warning: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17h.01"/>',
};

export function initLookup() {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    search(input.value);
  });

  input.addEventListener('input', updateClearButton);

  clearButton.addEventListener('click', () => {
    input.value = '';
    updateClearButton();
    input.focus();
  });

  // Tapping a synonym chip, "Add to Deck", or "Try Again".
  output.addEventListener('click', (event) => {
    const add = event.target.closest('[data-action="add"]');
    if (add) {
      addToDeck(add);
      return;
    }
    const chip = event.target.closest('[data-word]');
    if (chip) {
      search(chip.dataset.word);
      return;
    }
    if (event.target.closest('[data-action="retry"]')) search(lastQuery);
  });

  updateClearButton();
}

// Called when the Look Up tab is opened: put the cursor in the field,
// unless a result is showing (then the keyboard would just cover it).
export function focusLookup() {
  if (state === 'idle') input.focus({ preventScroll: true });
}

async function search(raw) {
  const query = normalizeWord(raw);
  if (!query) {
    input.focus();
    return;
  }

  input.value = query;
  updateClearButton();
  input.blur(); // hide the keyboard so the result is visible
  window.scrollTo(0, 0);

  if (inFlight) inFlight.abort();
  const controller = new AbortController();
  inFlight = controller;
  lastQuery = query;
  renderLoading();

  try {
    const entry = await lookupWord(query, { signal: controller.signal, keys: getMWKeys() });
    if (inFlight !== controller) return; // a newer search replaced this one
    const card = renderResult(entry);
    showDeckStatus(entry, card);
  } catch (err) {
    if (inFlight !== controller || err.kind === 'cancelled') return;
    renderError(err.kind || 'network', query);
  } finally {
    if (inFlight === controller) inFlight = null;
  }
}

function updateClearButton() {
  clearButton.hidden = input.value.length === 0;
}

// ---------- Rendering ----------
// Built with createElement/textContent (never innerHTML with API text),
// so odd characters in a definition can't break the page.

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function show(node, newState) {
  state = newState;
  output.replaceChildren(node);
  output.setAttribute('aria-busy', String(newState === 'loading'));
}

function renderLoading() {
  const card = el('div', 'result-card is-loading');
  card.setAttribute('aria-label', 'Looking up…');
  card.append(
    el('div', 'skeleton skeleton-title'),
    el('div', 'skeleton skeleton-pill'),
    el('div', 'skeleton skeleton-line'),
    el('div', 'skeleton skeleton-line'),
    el('div', 'skeleton skeleton-line short')
  );
  show(card, 'loading');
}

function renderResult(entry) {
  const card = el('article', 'result-card');

  card.append(el('h2', 'result-word', entry.word));
  if (entry.partOfSpeech) card.append(el('p', 'result-pos', entry.partOfSpeech));
  card.append(el('p', 'result-definition', entry.definition));

  if (entry.synonyms.length) {
    const section = el('div', 'result-synonyms');
    section.append(el('h3', 'section-label', 'Synonyms'));
    const chips = el('div', 'chips');
    for (const synonym of entry.synonyms) {
      const chip = el('button', 'chip', synonym);
      chip.type = 'button';
      chip.dataset.word = synonym;
      chip.setAttribute('aria-label', `Look up ${synonym}`);
      chips.append(chip);
    }
    section.append(chips);
    card.append(section);
  }

  card.append(sourceLine(entry));
  show(card, 'result');
  return card;
}

// Where the definition came from, and why, if it's the fallback.
const SOURCE_NAMES = { 'merriam-webster': 'Merriam-Webster', wiktionary: 'Wiktionary' };
const NOTICES = {
  'mw-not-found': 'Merriam-Webster doesn’t have this word, so this is from Wiktionary.',
  'mw-bad-key': 'Your Merriam-Webster key wasn’t accepted (check it in Deck › Settings), so this is from Wiktionary.',
  'mw-unavailable': 'Merriam-Webster didn’t answer, so this is from Wiktionary.',
};

function sourceLine(entry) {
  const text = NOTICES[entry.notice] || `From ${SOURCE_NAMES[entry.source] || 'the dictionary'}`;
  return el('p', `result-source${entry.notice ? ' is-notice' : ''}`, text);
}

// ---------- Add to Deck ----------
// Looking a word up never saves it. The card shows an "Add to Deck" button,
// or "Already in your deck" if it's saved from before.

let currentEntry = null;  // the dictionary result the button belongs to

async function showDeckStatus(entry, card) {
  currentEntry = entry;
  const actions = el('div', 'result-actions');
  card.append(actions);

  let existing = null;
  try {
    existing = await noteLookup(entry.word);
  } catch (err) {
    console.warn('Could not check deck:', err);  // still offer the button
  }
  actions.replaceChildren(existing ? inDeckBadge('Already in your deck') : addButton());
}

function addButton() {
  const button = el('button', 'button-add');
  button.type = 'button';
  button.dataset.action = 'add';
  button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  button.append(el('span', null, 'Add to Deck'));
  return button;
}

function inDeckBadge(text) {
  const badge = el('p', 'in-deck');
  badge.setAttribute('role', 'status');
  badge.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  badge.append(el('span', null, text));
  return badge;
}

async function addToDeck(button) {
  const entry = currentEntry;
  const actions = button.parentElement;
  if (!entry || button.disabled) return;

  button.disabled = true;  // no double-adds
  actions.querySelector('.save-error')?.remove();

  try {
    const { isNew } = await addWord(entry);
    actions.replaceChildren(inDeckBadge(isNew ? 'Added to your deck' : 'Already in your deck'));
    if (isNew) requestPersistentStorage();
  } catch (err) {
    console.warn('Could not save word:', err);
    button.disabled = false;
    actions.append(el('p', 'save-error', 'Couldn’t save this word. Try again.'));
  }
}

const ERRORS = {
  'not-found': {
    icon: 'notFound',
    title: (q) => `No results for “${q}”`,
    text: 'Check the spelling, or try a different word.',
    retry: false,
  },
  offline: {
    icon: 'offline',
    title: () => 'You’re offline',
    text: 'Looking up words needs an internet connection. Connect and try again.',
    retry: true,
  },
  timeout: {
    icon: 'warning',
    title: () => 'That took too long',
    text: 'The dictionary didn’t answer in time. Check your connection and try again.',
    retry: true,
  },
  network: {
    icon: 'offline',
    title: () => 'Can’t reach the dictionary',
    text: 'Check your internet connection and try again.',
    retry: true,
  },
  server: {
    icon: 'warning',
    title: () => 'Something went wrong',
    text: 'The dictionary is having trouble right now. Try again in a moment.',
    retry: true,
  },
};

function renderError(kind, query) {
  const info = ERRORS[kind] || ERRORS.network;
  const box = el('div', 'empty-state');
  box.setAttribute('role', 'alert');

  const icon = el('div', 'empty-icon');
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[info.icon]}</svg>`; // static markup only

  box.append(icon, el('h2', null, info.title(query)), el('p', null, info.text));

  if (info.retry) {
    const button = el('button', 'button-primary', 'Try Again');
    button.type = 'button';
    button.dataset.action = 'retry';
    box.append(button);
  }

  show(box, 'error');
}
