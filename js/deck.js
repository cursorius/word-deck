// WordDeck — deck.js
// The Deck screen: study stats, a search field, and every saved word
// (newest first) with when it's due. Tap a word to see, edit or delete it.

import { getAllWords } from './db.js';
import { deckStatus } from './srs.js';
import { backupIsStale, describeLastBackup } from './prefs.js';
import { openSettings } from './settings.js';
import { getStats } from './stats.js';
import { el, statTiles, studyTiles } from './ui.js';
import { openWord } from './word.js';

const subtitle = document.getElementById('deck-count');
const top = document.getElementById('deck-top');
const searchForm = document.getElementById('deck-search');
const searchInput = document.getElementById('deck-search-input');
const searchClear = document.getElementById('deck-search-clear');
const output = document.getElementById('deck-output');

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let words = [];

export function initDeck() {
  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    searchInput.blur();  // hide the keyboard
  });
  searchInput.addEventListener('input', () => {
    searchClear.hidden = !searchInput.value;
    renderList();
  });
  searchClear.addEventListener('click', () => {
    searchInput.value = '';
    searchClear.hidden = true;
    renderList();
    searchInput.focus();
  });
  output.addEventListener('click', (event) => {
    const row = event.target.closest('.word-row[data-id]');
    if (row) openWord(row.dataset.id, { onDeleted: removeRow });
  });
}

// Called every time the Deck tab is opened, so the list is always current.
export async function renderDeck() {
  try {
    words = await getAllWords();
  } catch (err) {
    console.warn('Could not load deck:', err);
    subtitle.textContent = '';
    top.replaceChildren();
    searchForm.hidden = true;
    output.replaceChildren(message(
      'Couldn’t open your deck',
      'Your words are stored on this phone but couldn’t be read just now. Close the app fully and open it again.'
    ));
    return;
  }

  subtitle.textContent = words.length === 1 ? '1 word' : `${words.length} words`;
  subtitle.hidden = words.length === 0;
  searchForm.hidden = words.length === 0;

  const now = Date.now();
  const parts = [];
  if (words.length) parts.push(statTiles(studyTiles(getStats(now))));
  if (words.length && backupIsStale(now)) parts.push(backupReminder());
  top.replaceChildren(...parts);

  renderList();
}

// The list itself, filtered by the search field.
function renderList() {
  if (!words.length) {
    output.replaceChildren(message(
      'Your deck is empty',
      'Look up a word and tap Add to Deck to save it here.'
    ));
    return;
  }

  const query = searchInput.value.trim().toLowerCase();
  const shown = query ? words.filter((w) => matches(w, query)) : words;
  if (!shown.length) {
    output.replaceChildren(message('No matches', `Nothing in your deck matches “${searchInput.value.trim()}”.`, 'search'));
    return;
  }

  const now = Date.now();
  const list = el('ul', 'word-list');
  list.setAttribute('aria-label', 'Saved words');
  for (const w of shown) {
    const item = el('li', 'word-item');
    const row = el('button', 'word-row');
    row.type = 'button';
    row.dataset.id = w.id;
    const head = el('span', 'word-row-top');
    head.append(el('span', 'word-row-word', w.word));
    if (w.partOfSpeech) head.append(el('span', 'word-row-pos', w.partOfSpeech));
    const status = deckStatus(w, now);
    if (status.label) head.append(el('span', `word-status is-${status.kind}`, status.label));
    row.append(head, el('span', 'word-row-def', w.definition));
    item.append(row);
    list.append(item);
  }
  output.replaceChildren(list);
}

// Words match on the word itself first, then on the definition or synonyms.
function matches(w, query) {
  return w.word.toLowerCase().includes(query)
    || w.definition.toLowerCase().includes(query)
    || (w.synonyms || []).some((s) => s.toLowerCase().includes(query));
}

// After a delete: fold the row away, then redraw the list.
function removeRow(id) {
  const item = output.querySelector(`.word-row[data-id="${CSS.escape(id)}"]`)?.parentElement;
  if (!item || reduceMotion.matches) { renderDeck(); return; }
  item.style.height = `${item.offsetHeight}px`;
  item.getBoundingClientRect();  // apply the fixed height before animating it away
  item.classList.add('is-removing');
  setTimeout(renderDeck, 260);
}

// A gentle nudge when there's no backup from the last week.
function backupReminder() {
  const button = el('button', 'backup-reminder');
  button.type = 'button';
  button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
  const label = el('span', 'backup-reminder-text');
  label.append(el('strong', null, 'Back up your deck'), el('span', null, `Last backup: ${describeLastBackup()}`));
  button.append(label, el('span', 'chevron', '›'));
  button.addEventListener('click', openSettings);
  return button;
}

const ICONS = {
  list: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
};

function message(title, text, icon = 'list') {
  const box = el('div', 'empty-state');
  const badge = el('div', 'empty-icon');
  badge.setAttribute('aria-hidden', 'true');
  badge.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[icon]}</svg>`;  // static markup only
  box.append(badge, el('h2', null, title), el('p', null, text));
  return box;
}
