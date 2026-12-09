// WordDeck — app.js
// Starts the app: switches between screens (tabs), sets up each screen,
// and registers the service worker.

import { initLookup, focusLookup } from './lookup.js';
import { initDeck, renderDeck } from './deck.js';
import { initReview, renderReview } from './review.js';
import { initSettings } from './settings.js';

const tabs = document.querySelectorAll('.tab');
const screens = document.querySelectorAll('.screen');
const STORAGE_KEY = 'worddeck:lastScreen';

function showScreen(name) {
  const target = document.getElementById('screen-' + name);
  if (!target) return;

  screens.forEach((screen) => {
    const active = screen === target;
    screen.hidden = !active;
    screen.classList.toggle('is-active', active);
  });

  tabs.forEach((tab) => {
    const active = tab.dataset.screen === name;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });

  window.scrollTo(0, 0);
  try { localStorage.setItem(STORAGE_KEY, name); } catch (e) { /* private mode etc. */ }

  if (name === 'lookup') focusLookup();
  if (name === 'deck') renderDeck();
  if (name === 'review') renderReview();
}

tabs.forEach((tab) => {
  tab.addEventListener('click', () => showScreen(tab.dataset.screen));
});

initLookup();
initReview();
initSettings();
initDeck();

// After an import or a settings change, refresh whichever screen is showing.
window.addEventListener('worddeck:data-changed', () => {
  const active = document.querySelector('.screen.is-active');
  if (active && active.id === 'screen-deck') renderDeck();
  if (active && active.id === 'screen-review') renderReview();
});

// Reopen the tab you were last on.
let last = null;
try { last = localStorage.getItem(STORAGE_KEY); } catch (e) { /* ignore */ }
if (last) showScreen(last);

// Register the service worker so the app shell works offline.
if ('serviceWorker' in navigator) {
  // When a new version's service worker takes over, reload once so the new
  // files are used straight away (skipped on the very first install).
  let hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) { hadController = true; return; }
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        // iOS often resumes a home-screen app instead of relaunching it, so
        // also check for a new version whenever the app comes back to the front.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') registration.update().catch(() => {});
        });
      })
      .catch((err) => {
        console.warn('Service worker registration failed:', err);
      });
  });
}
