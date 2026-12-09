// WordDeck — review.js
// The Review screen: pick a direction, flip cards, grade Again / Hard / Good / Easy.

import { getAllWords, updateCard } from './db.js';
import { buildQueue, gradeCard, previewIntervals, GRADES } from './srs.js';
import { getNewCardsPerDay } from './prefs.js';
import { recordReview, getStats } from './stats.js';
import { statTiles, studyTiles } from './ui.js';

const countLabel = document.getElementById('review-count');
const picker = document.getElementById('review-mode');
const stage = document.getElementById('review-stage');
const actions = document.getElementById('review-actions');

const MODE_KEY = 'worddeck:reviewMode';
const MODES = ['forward', 'reverse', 'mixed'];

let mode = loadMode();
let queue = [];          // cards still to show (after the current one)
let current = null;      // { id, direction, record }
let revealed = false;
let hintUsed = false;     // a hinted card can only be answered Again
let reviewedCount = 0;   // answered this session
let deckSize = 0;
let newHeldBack = 0;     // new cards over today's limit
let newLimit = 0;        // the limit used for this session
let busy = false;        // saving a grade

export function initReview() {
  for (const button of picker.querySelectorAll('[data-mode]')) {
    button.addEventListener('click', () => setMode(button.dataset.mode));
  }
  updatePicker();

  stage.addEventListener('click', (event) => {
    if (event.target.closest('[data-action="hint"]')) {
      showHint(event.target.closest('[data-action="hint"]'));
      return;
    }
    if (event.target.closest('.flashcard') && !revealed) reveal();
  });

  stage.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.classList.contains('flashcard') && !revealed) {
      event.preventDefault();
      reveal();
    }
  });

  actions.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    if (button.dataset.action === 'reveal') reveal();
    if (GRADES.includes(button.dataset.action)) grade(button.dataset.action);
  });
}

// Called every time the Review tab opens, so new words and due cards show up.
// A card already on screen stays put.
export async function renderReview() {
  let words;
  try {
    words = await getAllWords();
  } catch (err) {
    console.warn('Could not load deck:', err);
    showMessage('Couldn’t open your deck', 'Close the app fully and open it again.');
    return;
  }
  deckSize = words.length;

  newLimit = getNewCardsPerDay();
  const built = buildQueue(words, mode, Date.now(), Math.random, { newLimit });
  const fresh = built.cards;
  newHeldBack = built.newHeldBack;
  if (current) {
    const i = fresh.findIndex((c) => c.id === current.id && c.direction === current.direction);
    if (i >= 0) {
      current = fresh.splice(i, 1)[0];
      queue = fresh;
      updateCount();
      return;  // keep the card (and whether it's flipped) as it is
    }
    current = null;
  }
  queue = fresh;
  nextCard();
}

function setMode(newMode) {
  if (!MODES.includes(newMode) || newMode === mode) return;
  mode = newMode;
  try { localStorage.setItem(MODE_KEY, mode); } catch (e) { /* ignore */ }
  updatePicker();
  current = null;
  renderReview();
}

function loadMode() {
  try {
    const saved = localStorage.getItem(MODE_KEY);
    if (MODES.includes(saved)) return saved;
  } catch (e) { /* ignore */ }
  return 'forward';
}

function updatePicker() {
  for (const button of picker.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-checked', String(button.dataset.mode === mode));
  }
}

function updateCount() {
  const remaining = current ? [current, ...queue] : queue;
  const fresh = remaining.filter((c) => c.isNew).length;
  countLabel.textContent = deckSize
    ? `${remaining.length} due` + (fresh ? ` · ${fresh} new` : '')
    : '';
  countLabel.hidden = !deckSize;
  picker.hidden = !deckSize;
}

// ---------- Session flow ----------

function nextCard() {
  current = queue.shift() || null;
  revealed = false;
  hintUsed = false;
  updateCount();

  if (!deckSize) {
    showMessage('No cards yet', 'Look up a word and tap Add to Deck. It will show up here to review.', 'deck');
  } else if (!current) {
    showDone();
  } else {
    renderCard();
  }
}

function reveal() {
  if (!current || revealed) return;
  revealed = true;
  const card = stage.querySelector('.flashcard');
  card.classList.add('is-flipped');
  card.removeAttribute('role');
  card.removeAttribute('tabindex');
  card.removeAttribute('aria-label');
  card.querySelector('.face-front').setAttribute('aria-hidden', 'true');
  card.querySelector('.face-back').removeAttribute('aria-hidden');
  renderGradeButtons();
}

async function grade(answer) {
  if (!current || !revealed || busy) return;
  busy = true;
  setButtonsDisabled(true);

  const item = current;
  if (hintUsed) answer = 'again';  // needing the hint means you didn't recall it
  const updated = gradeCard(item.record.cards[item.direction], answer);

  try {
    await updateCard(item.id, item.direction, updated);
  } catch (err) {
    console.warn('Could not save review:', err);
    busy = false;
    setButtonsDisabled(false);
    showActionError('Couldn’t save your answer. Try again.');
    return;
  }

  item.record.cards[item.direction] = updated;
  item.isNew = false;
  await cardLeaves(answer);
  reviewedCount += 1;
  recordReview();
  // "Again" means see it again soon: put it back at the end of this session.
  if (answer === 'again') queue.push(item);

  busy = false;
  nextCard();
}

// The answered card slides off (left for Again, right otherwise) before
// the next one comes in. Skipped when Reduce Motion is on.
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function cardLeaves(answer) {
  const card = stage.querySelector('.flashcard');
  if (!card || reduceMotion.matches) return Promise.resolve();
  card.classList.add(answer === 'again' ? 'is-leaving-again' : 'is-leaving');
  return new Promise((resolve) => setTimeout(resolve, 180));
}

// ---------- Rendering ----------
// Built with createElement/textContent so dictionary text can't break the page.

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function renderCard() {
  const { record, direction } = current;
  const card = el('div', 'flashcard');
  card.setAttribute('role', 'button');
  card.setAttribute('tabindex', '0');
  card.setAttribute('aria-label', 'Show answer');

  const inner = el('div', 'flashcard-inner');
  const front = el('div', 'face face-front');
  const back = el('div', 'face face-back');
  back.setAttribute('aria-hidden', 'true');

  if (direction === 'forward') {
    // Front: the word. Back: the meaning.
    front.append(el('p', 'face-label', 'What does it mean?'), el('h2', 'face-word', record.word));
    if (record.partOfSpeech) front.append(el('p', 'result-pos', record.partOfSpeech));
    front.append(el('p', 'face-tap', 'Tap to reveal'));

    back.append(el('h2', 'face-word-small', record.word));
    if (record.partOfSpeech) back.append(el('p', 'result-pos', record.partOfSpeech));
    back.append(el('p', 'face-definition', record.definition));
    appendSynonyms(back, record);
  } else {
    // Front: the meaning (+ optional hint). Back: the word.
    front.append(el('p', 'face-label', 'What’s the word?'));
    if (record.partOfSpeech) front.append(el('p', 'result-pos', record.partOfSpeech));
    front.append(el('p', 'face-definition', record.definition));
    const hint = el('button', 'hint-button', 'Show hint');
    hint.type = 'button';
    hint.dataset.action = 'hint';
    front.append(hint);

    back.append(el('h2', 'face-word', record.word));
    if (record.partOfSpeech) back.append(el('p', 'result-pos', record.partOfSpeech));
    back.append(el('p', 'face-definition is-secondary', record.definition));
    appendSynonyms(back, record);
  }

  inner.append(front, back);
  card.append(inner);
  stage.replaceChildren(card);

  const show = el('button', 'button-review is-primary', 'Show Answer');
  show.type = 'button';
  show.dataset.action = 'reveal';
  actions.replaceChildren(show);
}

function appendSynonyms(face, record) {
  if (!record.synonyms || !record.synonyms.length) return;
  const p = el('p', 'face-synonyms');
  p.append(el('span', 'face-synonyms-label', 'Synonyms '), document.createTextNode(record.synonyms.join(', ')));
  face.append(p);
}

// "s _ _ _ _ _ _ _ _ _ _" : first letter, then a blank per letter.
// Spaces and hyphens stay visible so multi-word entries make sense.
export function hintFor(word) {
  const chars = Array.from(word);
  const letters = chars.filter((c) => /\p{L}/u.test(c)).length;
  let first = true;
  const pattern = chars.map((c) => {
    if (!/\p{L}/u.test(c)) return c === ' ' ? '  ' : c;
    if (first) { first = false; return c; }
    return '_';
  }).join(' ').replace(/ {3,}/g, '   ');
  return { pattern, letters };
}

function showHint(button) {
  const { pattern, letters } = hintFor(current.record.word);
  const hint = el('p', 'hint');
  hint.append(el('span', 'hint-pattern', pattern), el('span', 'hint-count', `${letters} ${letters === 1 ? 'letter' : 'letters'}`));
  button.replaceWith(hint);
  hintUsed = true;
}

const GRADE_LABELS = { again: 'Again', hard: 'Hard', good: 'Good', easy: 'Easy' };

// Four buttons, each showing when you'd see the card next ("Good · 3d").
// After a hint, Again is the only honest answer, so it's the only button.
function renderGradeButtons() {
  const next = previewIntervals(current.record.cards[current.direction]);
  const row = el('div', 'grade-row');
  for (const grade of hintUsed ? ['again'] : GRADES) {
    const button = el('button', `button-grade is-${grade}`);
    button.type = 'button';
    button.dataset.action = grade;
    button.setAttribute('aria-label', `${GRADE_LABELS[grade]}, next review in ${next[grade]}`);
    button.append(el('span', 'grade-name', GRADE_LABELS[grade]), el('span', 'grade-interval', next[grade]));
    row.append(button);
  }
  actions.replaceChildren(row);
}

function setButtonsDisabled(disabled) {
  for (const b of actions.querySelectorAll('button')) b.disabled = disabled;
}

function showActionError(text) {
  actions.querySelector('.save-error')?.remove();
  actions.append(el('p', 'save-error', text));
}

function showDone() {
  let text;
  if (reviewedCount) text = `You reviewed ${reviewedCount} ${reviewedCount === 1 ? 'card' : 'cards'}. Nice work.`;
  else if (newHeldBack) text = 'No reviews are due right now.';
  else text = 'Nothing is due right now. Come back later, or add new words from Look Up.';

  if (newHeldBack) {
    const waiting = `${newHeldBack} new ${newHeldBack === 1 ? 'card is' : 'cards are'} waiting`;
    text += newLimit === 0
      ? ` New cards are paused (your daily limit is 0 in Settings); ${waiting}.`
      : ` You’ve reached today’s limit of ${newLimit} new cards; ${waiting} for tomorrow.`;
  }
  showMessage('Done for today', text, 'done');
  stage.querySelector('.empty-icon').classList.add('is-done');
  const stats = getStats();
  if (stats.today) stage.querySelector('.empty-state').append(statTiles(studyTiles(stats)));
}

const ICONS = {
  done: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  deck: '<rect x="3" y="6" width="14" height="14" rx="3"/><path d="M7 3h11a3 3 0 0 1 3 3v11"/>',
  warning: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17h.01"/>',
};

function showMessage(title, text, icon = 'warning') {
  const box = el('div', 'empty-state');
  const badge = el('div', 'empty-icon');
  badge.setAttribute('aria-hidden', 'true');
  badge.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[icon]}</svg>`;  // static markup only
  box.append(badge, el('h2', null, title), el('p', null, text));
  stage.replaceChildren(box);
  actions.replaceChildren();
}
