// WordDeck — word.js
// The word details sheet, opened by tapping a word on the Deck tab.
// Shows the card and its review progress, lets you edit the text
// (part of speech, definition, synonyms) and delete the word.

import { getWord, updateWordDetails, deleteWord } from './db.js';
import { cardStatus, isNewCard, formatInterval } from './srs.js';
import { openSheet, closeSheet } from './sheet.js';
import { el } from './ui.js';

const sheet = document.getElementById('word-sheet');
const title = document.getElementById('word-sheet-title');
const body = document.getElementById('word-sheet-body');
const cancelButton = sheet.querySelector('[data-action="cancel"]');
const doneButton = sheet.querySelector('.sheet-done');

const MAX_SYNONYMS = 5;

let record = null;
let editing = false;
let busy = false;
let onDeleted = null;

sheet.addEventListener('click', (event) => {
  // Tapping the dimmed backdrop closes the sheet, but never throws away an edit.
  if (event.target === sheet) { if (!editing) close(); return; }
  const button = event.target.closest('[data-action]');
  if (!button || busy) return;
  const action = button.dataset.action;
  if (action === 'close') close();
  if (action === 'edit') showEdit();
  if (action === 'cancel') showView();
  if (action === 'save') save();
  if (action === 'delete') remove();
});

// Escape key (on a keyboard): leave edit mode first, then close.
sheet.addEventListener('cancel', (event) => {
  event.preventDefault();
  if (editing) showView(); else close();
});

export async function openWord(id, options = {}) {
  onDeleted = options.onDeleted || null;
  try {
    record = await getWord(id);
  } catch (err) {
    console.warn('Could not open word:', err);
    record = null;
  }
  if (!record) { changed(); return; }  // gone (deleted elsewhere): just refresh
  showView();
  openSheet(sheet);
}

function close() {
  editing = false;
  closeSheet(sheet);
}

// ---------- View ----------

function showView() {
  editing = false;
  title.textContent = record.word;
  title.classList.add('is-quiet');   // the big word in the body is the title
  cancelButton.hidden = true;
  doneButton.textContent = 'Done';
  doneButton.dataset.action = 'close';
  doneButton.disabled = false;

  const hero = el('div', 'detail-hero');
  hero.append(el('h3', 'detail-word', record.word));
  if (record.partOfSpeech) hero.append(el('p', 'result-pos', record.partOfSpeech));

  const card = el('div', 'group detail-card');
  card.append(el('p', 'detail-definition', record.definition));
  if (record.synonyms && record.synonyms.length) {
    const syn = el('p', 'detail-synonyms');
    syn.append(el('span', 'face-synonyms-label', 'Synonyms '), document.createTextNode(record.synonyms.join(', ')));
    card.append(syn);
  }

  const now = Date.now();
  const progress = el('div', 'group');
  progress.append(
    progressRow('Word → Def', record.cards.forward, now),
    progressRow('Def → Word', record.cards.reverse, now),
  );

  const looked = record.lookupCount || 1;
  const added = new Date(record.addedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const from = record.editedAt ? 'Edited by you'
    : record.source === 'merriam-webster' ? 'From Merriam-Webster'
    : 'From Wiktionary';
  const footer = el('p', 'group-footer', `Added ${added} · Looked up ${looked} ${looked === 1 ? 'time' : 'times'} · ${from}`);

  const actions = el('div', 'group detail-actions');
  actions.append(
    rowButton('edit', 'Edit Card', '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
  );
  const danger = el('div', 'group detail-actions');
  danger.append(
    rowButton('delete', 'Delete Word', '<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13M9 7V4h6v3"/>', 'is-danger'),
  );

  body.replaceChildren(
    hero, card,
    el('h3', 'group-label', 'Review progress'), progress, footer,
    actions, danger,
  );
  body.classList.remove('is-editing');
}

// "Word → Def  ·  Interval 3d · Forgot once   [Tomorrow]"
function progressRow(label, card, now) {
  const row = el('div', 'group-row progress-row');
  const text = el('span', 'progress-text');
  text.append(el('span', null, label), el('span', 'progress-detail', describeCard(card)));
  const status = cardStatus(card, now);
  row.append(text, el('span', `word-status is-${status.kind}`, status.label));
  return row;
}

function describeCard(card) {
  if (isNewCard(card)) return 'Not studied yet';
  const parts = [card.interval > 0 ? `Interval ${formatInterval(Math.round(card.interval))}` : 'Learning'];
  if (card.lapses === 1) parts.push('Forgot once');
  else if (card.lapses > 1) parts.push(`Forgot ${card.lapses} times`);
  return parts.join(' · ');
}

function rowButton(action, label, icon, extra = '') {
  const button = el('button', `group-row row-button ${extra}`.trim());
  button.type = 'button';
  button.dataset.action = action;
  button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>`;  // static markup only
  button.append(document.createTextNode(label));
  return button;
}

// ---------- Edit ----------

function showEdit() {
  editing = true;
  title.textContent = 'Edit Card';
  title.classList.remove('is-quiet');
  cancelButton.hidden = false;
  doneButton.textContent = 'Save';
  doneButton.dataset.action = 'save';

  const pos = field('input', 'edit-pos', record.partOfSpeech || '');
  pos.maxLength = 40;
  pos.placeholder = 'e.g. noun';

  const def = field('textarea', 'edit-definition', record.definition);
  def.maxLength = 2000;
  def.rows = 4;
  def.addEventListener('input', () => { doneButton.disabled = !def.value.trim(); });

  const syn = field('input', 'edit-synonyms', (record.synonyms || []).join(', '));
  syn.placeholder = 'e.g. corrupt, bribable';

  body.replaceChildren(
    el('h3', 'group-label', record.word),
    labelled('Part of speech', pos),
    labelled('Definition', def),
    labelled('Synonyms', syn),
    el('p', 'group-footer', `Separate synonyms with commas (up to ${MAX_SYNONYMS}). Editing keeps your review progress.`),
    el('p', 'settings-status', ''),
  );
  body.classList.add('is-editing');
  def.focus();
  def.setSelectionRange(def.value.length, def.value.length);
}

function field(tag, id, value) {
  const input = el(tag, 'edit-field');
  input.id = id;
  input.value = value;
  if (tag === 'input') input.type = 'text';
  input.autocapitalize = 'off';
  input.spellcheck = true;
  return input;
}

function labelled(text, input) {
  const group = el('div', 'group edit-group');
  const label = el('label', 'edit-label', text);
  label.htmlFor = input.id;
  group.append(label, input);
  return group;
}

// "corrupt, bribable,, Corrupt " -> ["corrupt", "bribable"]
export function parseSynonyms(text) {
  const seen = new Set();
  const out = [];
  for (const raw of text.split(',')) {
    const s = raw.trim().slice(0, 60);
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
  }
  return out.slice(0, MAX_SYNONYMS);
}

async function save() {
  const definition = body.querySelector('#edit-definition').value.trim();
  if (!definition) return;
  busy = true;
  doneButton.disabled = true;
  try {
    record = await updateWordDetails(record.id, {
      partOfSpeech: body.querySelector('#edit-pos').value.trim(),
      definition,
      synonyms: parseSynonyms(body.querySelector('#edit-synonyms').value),
    });
    showView();
    changed();
  } catch (err) {
    console.warn('Could not save edit:', err);
    const status = body.querySelector('.settings-status');
    status.textContent = 'Couldn’t save your changes. Try again.';
    status.className = 'settings-status is-error';
    doneButton.disabled = false;
  } finally {
    busy = false;
  }
}

// ---------- Delete ----------

async function remove() {
  const ok = window.confirm(
    `Delete “${record.word}” from your deck?\n\nIts review progress will be lost. You can always look it up and add it again.`
  );
  if (!ok) return;
  busy = true;
  try {
    await deleteWord(record.id);
  } catch (err) {
    console.warn('Could not delete word:', err);
    busy = false;
    window.alert('Couldn’t delete the word. Try again.');
    return;
  }
  busy = false;
  const id = record.id;
  await closeSheet(sheet);
  if (onDeleted) onDeleted(id); else changed();
}

// Let the rest of the app know the deck changed.
function changed() {
  window.dispatchEvent(new Event('worddeck:data-changed'));
}
