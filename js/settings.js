// WordDeck — settings.js
// The Settings sheet (opened from the Deck tab): new-cards-per-day limit,
// export a backup, import a backup.

import { getAllWords, putWords } from './db.js';
import { openSheet, closeSheet } from './sheet.js';
import { checkKeys } from './dictionary.js';
import { getReviewLog, setReviewLog, mergeLogs } from './stats.js';
import { buildBackup, backupFileName, parseBackup, mergeWords, BackupError, MAX_FILE_BYTES } from './backup.js';
import {
  getNewCardsPerDay, setNewCardsPerDay, setLastBackup, describeLastBackup, getMWKeys, setMWKeys,
  LIMIT_MIN, LIMIT_MAX, LIMIT_STEP,
} from './prefs.js';

const sheet = document.getElementById('settings');
const limitValue = document.getElementById('limit-value');
const footer = document.getElementById('backup-footer');
const statusLine = document.getElementById('settings-status');
const fileInput = document.getElementById('import-file');
const exportButton = sheet.querySelector('[data-action="export"]');
const learnersInput = document.getElementById('mw-learners-key');
const thesaurusInput = document.getElementById('mw-thesaurus-key');
const keyStatus = document.getElementById('key-status');

// The backup file is prepared as soon as the sheet opens. iOS only lets a
// page open the share sheet straight after a tap, so there must be no
// waiting between tapping Export and sharing.
let prepared = null;   // { file, wordCount }

export function initSettings() {
  document.getElementById('open-settings').addEventListener('click', openSettings);

  sheet.addEventListener('click', (event) => {
    if (event.target === sheet) { closeSettings(); return; }  // tapped the dimmed backdrop
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'close') closeSettings();
    if (action === 'limit-down') changeLimit(-LIMIT_STEP);
    if (action === 'limit-up') changeLimit(LIMIT_STEP);
    if (action === 'export') exportBackup();
    if (action === 'import') { setStatus(''); fileInput.click(); }
    if (action === 'check-keys') checkMWKeys(button);
  });

  // Keys are saved as you type or paste.
  for (const input of [learnersInput, thesaurusInput]) {
    input.addEventListener('input', () => {
      setMWKeys({ learners: learnersInput.value, thesaurus: thesaurusInput.value });
      setKeyStatus('');
    });
  }

  fileInput.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';  // so picking the same file again still triggers
    if (file) importBackup(file);
  });
}

export function openSettings() {
  setStatus('');
  setKeyStatus('');
  showKeys();
  showLimit();
  updateFooter();
  prepareExport();
  showVersion();
  openSheet(sheet);
}

// Shows which version is installed, read from the service worker's cache
// name (e.g. "worddeck-v9" → "Version 9").
async function showVersion() {
  const el = document.getElementById('app-version');
  if (!el || !('caches' in window)) return;
  try {
    const keys = await caches.keys();
    const key = keys.filter((k) => /^worddeck-v\d+$/.test(k))
      .sort((a, b) => Number(b.slice(10)) - Number(a.slice(10)))[0];
    el.textContent = key ? `WordDeck · Version ${key.slice(10)}` : '';
  } catch {
    el.textContent = '';
  }
}

function closeSettings() {
  closeSheet(sheet);
}

// ---------- Dictionary keys ----------

function showKeys() {
  const keys = getMWKeys();
  learnersInput.value = keys.learners;
  thesaurusInput.value = keys.thesaurus;
}

const KEY_RESULTS = {
  ok: 'works',
  'bad-key': 'wasn’t accepted. Check it was copied fully, and that it’s for this dictionary',
  network: 'couldn’t be checked (no connection?)',
  server: 'couldn’t be checked (Merriam-Webster had a problem)',
  missing: 'isn’t set',
};

async function checkMWKeys(button) {
  const keys = getMWKeys();
  if (!keys.learners && !keys.thesaurus) {
    setKeyStatus('Paste your keys first.', 'error');
    return;
  }
  button.disabled = true;
  setKeyStatus('Checking…');
  const result = await checkKeys(keys);
  button.disabled = false;
  const allOk = result.learners === 'ok' && result.thesaurus === 'ok';
  setKeyStatus(
    `Learner’s key ${KEY_RESULTS[result.learners]}. Thesaurus key ${KEY_RESULTS[result.thesaurus]}.`,
    allOk ? 'ok' : 'error'
  );
}

function setKeyStatus(text, kind = '') {
  keyStatus.textContent = text;
  keyStatus.className = `settings-status${kind ? ` is-${kind}` : ''}`;
}

// ---------- New cards per day ----------

function showLimit() {
  const n = getNewCardsPerDay();
  limitValue.textContent = String(n);
  sheet.querySelector('[data-action="limit-down"]').disabled = n <= LIMIT_MIN;
  sheet.querySelector('[data-action="limit-up"]').disabled = n >= LIMIT_MAX;
}

function changeLimit(delta) {
  const current = getNewCardsPerDay();
  // Snap to the step, so an imported odd value like 23 moves to 20 / 25.
  const stepped = delta > 0
    ? Math.floor(current / LIMIT_STEP) * LIMIT_STEP + LIMIT_STEP
    : Math.ceil(current / LIMIT_STEP) * LIMIT_STEP - LIMIT_STEP;
  setNewCardsPerDay(Math.min(LIMIT_MAX, Math.max(LIMIT_MIN, stepped)));
  showLimit();
  prepareExport();  // the backup includes this setting
  dataChanged();
}

// ---------- Export ----------

async function prepareExport() {
  prepared = null;
  exportButton.disabled = true;
  try {
    const words = await getAllWords();
    const json = JSON.stringify(buildBackup(words, { newCardsPerDay: getNewCardsPerDay() }, Date.now(), getReviewLog()), null, 1);
    const file = new File([json], backupFileName(), { type: 'application/json' });
    prepared = { file, wordCount: words.length };
  } catch (err) {
    console.warn('Could not prepare backup:', err);
    setStatus('Couldn’t read your deck to back it up. Close the app fully and try again.', 'error');
  } finally {
    exportButton.disabled = !prepared;
  }
}

async function exportBackup() {
  if (!prepared) return;
  const { file, wordCount } = prepared;
  const done = () => {
    setLastBackup();
    updateFooter();
    setStatus(`Backup of ${wordCount} ${wordCount === 1 ? 'word' : 'words'} exported.`, 'ok');
  };

  // iPhone: the share sheet, where "Save to Files" puts it in Files / iCloud Drive.
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'WordDeck backup' });
      done();
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;  // closed the share sheet: nothing saved
      console.warn('Share failed, downloading instead:', err);
    }
  }

  // Elsewhere (or if sharing failed): a normal file download.
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  done();
}

// ---------- Import ----------

async function importBackup(file) {
  try {
    if (file.size > MAX_FILE_BYTES) throw new BackupError('That file is too large to be a WordDeck backup.');
    const backup = parseBackup(await file.text());
    const existing = await getAllWords();
    const { toWrite, added, updated, kept } = mergeWords(existing, backup.words);
    const limit = backup.settings.newCardsPerDay;
    const limitChanges = limit !== undefined && limit !== getNewCardsPerDay();
    // Study history (streak, reviews per day) is merged quietly: it can only grow.
    const mergeHistory = () => setReviewLog(mergeLogs(getReviewLog(), backup.reviewLog));

    if (!toWrite.length && !limitChanges) {
      mergeHistory();
      dataChanged();
      setStatus(`Nothing to import: your deck already has everything in this backup (${backup.words.length} ${backup.words.length === 1 ? 'word' : 'words'}).`, 'ok');
      return;
    }

    const made = backup.exportedAt ? ` made ${new Date(backup.exportedAt).toLocaleDateString()}` : '';
    const lines = [
      `Import the backup${made}?`,
      '',
      `• ${added} new ${added === 1 ? 'word' : 'words'} will be added`,
      `• ${updated} ${updated === 1 ? 'word' : 'words'} will be updated with newer progress from the backup`,
      `• ${kept} ${kept === 1 ? 'word' : 'words'} already on this phone will be kept as they are`,
    ];
    if (limitChanges) lines.push(`• New cards per day will be set to ${limit}`);
    lines.push('', 'Nothing will be deleted.');
    if (!window.confirm(lines.join('\n'))) return;

    if (toWrite.length) await putWords(toWrite);
    if (limitChanges) { setNewCardsPerDay(limit); showLimit(); }
    mergeHistory();

    let message = `Imported: ${added} added, ${updated} updated, ${kept} unchanged.`;
    if (backup.skipped) message += ` ${backup.skipped} damaged ${backup.skipped === 1 ? 'entry was' : 'entries were'} skipped.`;
    setStatus(message, 'ok');
    prepareExport();
    dataChanged();
  } catch (err) {
    console.warn('Import failed:', err);
    setStatus(err instanceof BackupError ? err.message : 'Couldn’t import that file. Nothing was changed.', 'error');
  }
}

// ---------- Helpers ----------

function updateFooter() {
  footer.textContent =
    'Your deck is stored only on this iPhone, and iOS can clear it. Export a backup now and then, '
    + `and keep it in Files or iCloud Drive. Last backup: ${describeLastBackup()}.`;
}

function setStatus(text, kind = '') {
  statusLine.textContent = text;
  statusLine.className = `settings-status${kind ? ` is-${kind}` : ''}`;
}

// Let the rest of the app know the deck or settings changed.
function dataChanged() {
  window.dispatchEvent(new Event('worddeck:data-changed'));
}
