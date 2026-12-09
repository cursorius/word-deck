// WordDeck — ui.js
// Small shared pieces for building the screens.

// Make an element with an optional class and text. Text is always set with
// textContent, so dictionary or user text can never break the page.
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

const STAT_ICONS = {
  streak: '<path d="M12 21c-4 0-7-2.7-7-6.6 0-3.3 2.3-5.4 3.8-7.4.4 1.8 1.4 3 2.7 3.6C11.9 7.2 13 4.6 15.2 3c-.2 3 1.2 4.8 2.4 6.4 1 1.4 1.4 2.8 1.4 4.6C19 18.2 16 21 12 21z"/>',
  today: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  words: '<rect x="3" y="6" width="14" height="14" rx="3"/><path d="M7 3h11a3 3 0 0 1 3 3v11"/>',
};

// A row of small stat tiles, e.g. [{ kind: 'streak', value: 3, label: 'day streak' }].
export function statTiles(items) {
  const row = el('div', 'stat-tiles');
  for (const { kind, value, label } of items) {
    const tile = el('div', `stat-tile is-${kind}`);
    const icon = el('span', 'stat-icon');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = `<svg viewBox="0 0 24 24">${STAT_ICONS[kind]}</svg>`;  // static markup only
    tile.append(icon, el('span', 'stat-value', String(value)), el('span', 'stat-label', label));
    row.append(tile);
  }
  return row;
}

// The usual pair: daily streak and cards reviewed today.
export function studyTiles({ streak, today }) {
  return [
    { kind: 'streak', value: streak, label: 'day streak' },
    { kind: 'today', value: today, label: 'reviewed today' },
  ];
}
