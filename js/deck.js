// WordDeck — deck.js
// The Deck screen: a list of every saved word, newest first, with when it's due.

import { getAllWords } from './db.js';
import { deckStatus } from './srs.js';

const subtitle = document.getElementById('deck-count');
const output = document.getElementById('deck-output');

// Called every time the Deck tab is opened, so the list is always current.
export async function renderDeck() {
  let words;
  try {
    words = await getAllWords();
  } catch (err) {
    console.warn('Could not load deck:', err);
    subtitle.textContent = '';
    output.replaceChildren(message(
      'Couldn’t open your deck',
      'Your words are stored on this phone but couldn’t be read just now. Close the app fully and open it again.'
    ));
    return;
  }

  subtitle.textContent = words.length === 1 ? '1 word' : `${words.length} words`;
  subtitle.hidden = words.length === 0;

  if (!words.length) {
    output.replaceChildren(message(
      'Your deck is empty',
      'Look up a word and tap Add to Deck to save it here.'
    ));
    return;
  }

  const now = Date.now();
  const list = el('ul', 'word-list');
  list.setAttribute('aria-label', 'Saved words');
  for (const w of words) {
    const row = el('li', 'word-row');
    const top = el('div', 'word-row-top');
    top.append(el('span', 'word-row-word', w.word));
    if (w.partOfSpeech) top.append(el('span', 'word-row-pos', w.partOfSpeech));
    const status = deckStatus(w, now);
    if (status.label) top.append(el('span', `word-status is-${status.kind}`, status.label));
    row.append(top, el('p', 'word-row-def', w.definition));
    list.append(row);
  }
  output.replaceChildren(list);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function message(title, text) {
  const box = el('div', 'empty-state');
  const icon = el('div', 'empty-icon');
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/></svg>';
  box.append(icon, el('h2', null, title), el('p', null, text));
  return box;
}
