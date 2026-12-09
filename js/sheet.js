// WordDeck — sheet.js
// Opening and closing the iOS-style bottom sheets (Settings, word details).
// Closing slides the sheet down first, instead of it vanishing.

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

export function openSheet(sheet) {
  sheet.classList.remove('is-closing');
  if (typeof sheet.showModal === 'function') {
    if (!sheet.open) sheet.showModal();
  } else {
    sheet.setAttribute('open', '');
  }
}

// Resolves once the sheet is fully closed.
export function closeSheet(sheet) {
  return new Promise((resolve) => {
    if (!sheet.open) { resolve(); return; }
    const finish = () => {
      sheet.classList.remove('is-closing');
      if (typeof sheet.close === 'function') sheet.close();
      else sheet.removeAttribute('open');
      resolve();
    };
    if (reduceMotion.matches) { finish(); return; }
    sheet.classList.add('is-closing');
    let done = false;
    const once = () => { if (!done) { done = true; finish(); } };
    sheet.addEventListener('animationend', once, { once: true });
    setTimeout(once, 300);  // in case the animation event never arrives
  });
}
