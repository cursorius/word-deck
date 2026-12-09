// WordDeck — db.js
// A small wrapper around IndexedDB, the browser's built-in database.
// Everything is stored on the phone; nothing is sent anywhere.

import { newCard } from './srs.js';

const DB_NAME = 'worddeck';
const DB_VERSION = 1;
const STORE = 'words';

let dbPromise = null;

// Open (and on first run, create) the database. Reuses one connection.
function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    // Runs only when the database is new or DB_VERSION goes up.
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('addedAt', 'addedAt');
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      // If the app is updated in another tab, let go so the update can proceed.
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    request.onerror = () => { dbPromise = null; reject(request.error); };
    request.onblocked = () => { dbPromise = null; reject(new Error('Database is blocked')); };
  });

  return dbPromise;
}

// Called on every lookup. If the word is already in the deck, bump its
// lookupCount (review progress is never touched) and return the record.
// Returns null if the word isn't saved. Never adds anything.
export async function noteLookup(word) {
  const db = await openDB();
  const id = wordId(word);

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    let record = null;

    const getRequest = store.get(id);
    getRequest.onsuccess = () => {
      record = getRequest.result || null;
      if (record) {
        record.lookupCount = (record.lookupCount || 0) + 1;
        store.put(record);
      }
    };

    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Lookup note was cancelled'));
  });
}

// Called when "Add to Deck" is tapped. Creates the record with two fresh
// cards. If the word is somehow already saved, leaves it exactly as is.
// Resolves to { record, isNew }.
export async function addWord(entry, now = Date.now()) {
  const db = await openDB();
  const id = wordId(entry.word);

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    let result;

    const getRequest = store.get(id);
    getRequest.onsuccess = () => {
      const existing = getRequest.result;
      if (existing) {
        result = { record: existing, isNew: false };
        return;
      }
      const record = {
        id,
        word: entry.word,
        partOfSpeech: entry.partOfSpeech,
        definition: entry.definition,
        synonyms: entry.synonyms.slice(0, 5),
        source: entry.source || 'wiktionary',   // which dictionary the definition came from
        addedAt: now,
        lookupCount: 1,
        cards: {
          forward: newCard(now),  // word -> definition
          reverse: newCard(now),  // definition -> word
        },
      };
      store.put(record);
      result = { record, isNew: true };
    };

    // Only report success once the write is safely committed.
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Save was cancelled'));
  });
}

// Save the result of one review. `direction` is 'forward' or 'reverse'.
// Only that card changes; the rest of the word's record is left alone.
export async function updateCard(id, direction, card) {
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);

    const getRequest = store.get(id);
    getRequest.onsuccess = () => {
      const record = getRequest.result;
      if (!record) return;  // deleted meanwhile: nothing to update
      record.cards[direction] = card;
      store.put(record);
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Update was cancelled'));
  });
}

// Save many records in one go (used when importing a backup).
// All or nothing: if any write fails, none of them are saved.
export async function putWords(records) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    for (const record of records) store.put(record);
    tx.oncomplete = () => resolve(records.length);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Import was cancelled'));
  });
}

// One saved word, or null if it isn't in the deck.
export async function getWord(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

// Edit a card's text (part of speech, definition, synonyms).
// Review progress is never touched. Resolves to the updated record.
export async function updateWordDetails(id, { partOfSpeech, definition, synonyms }) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    let record = null;

    const getRequest = store.get(id);
    getRequest.onsuccess = () => {
      record = getRequest.result || null;
      if (!record) return;  // deleted meanwhile
      record.partOfSpeech = partOfSpeech;
      record.definition = definition;
      record.synonyms = synonyms.slice(0, 5);
      record.editedAt = Date.now();
      store.put(record);
    };

    tx.oncomplete = () => record ? resolve(record) : reject(new Error('Word not found'));
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Edit was cancelled'));
  });
}

// Remove a word (both of its cards) from the deck.
export async function deleteWord(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Delete was cancelled'));
  });
}

function wordId(word) {
  return String(word).trim().toLowerCase();
}

// All saved words, newest first.
export async function getAllWords() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
    request.onsuccess = () => {
      resolve(request.result.sort((a, b) => b.addedAt - a.addedAt));
    };
    request.onerror = () => reject(request.error);
  });
}

// Ask the browser not to clear our data when the phone is low on space.
// iOS may say no; that's fine, and it's why Milestone 6 adds backups.
export async function requestPersistentStorage() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      if (!(await navigator.storage.persisted())) await navigator.storage.persist();
    }
  } catch (e) { /* not supported: ignore */ }
}
