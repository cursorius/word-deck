# WordDeck — Project Instructions for Claude

## What this is
A personal vocabulary app for one user (me), used on an iPhone as a home-screen web app (PWA).
1. I look up an English word and see its main definition and synonyms.
2. After looking up a word, I tap **Add to Deck** to save it to a built-in flashcard deck. Looking a word up never saves it on its own, so I can skip words or definitions I don't want.
3. I review the deck with Anki-style spaced repetition, in either direction:
   - **Word → Definition** (see the word, recall the meaning)
   - **Definition → Word** (see the meaning, recall the word)

It's a personal app, but it should look and feel like a polished, native iOS app.

## About me (how to work with me)
- I'm not a developer. I know basic PowerShell and Python, and I have an IT/MSP background.
- I want to build technical fluency as we go. When you introduce a new concept (e.g. API, IndexedDB, service worker, commit, pull request), explain it in 1–3 plain-language sentences.
- At the end of each work session, give me a short summary: what changed, how to test it on my phone, and anything I need to do (e.g. merge a pull request).
- Build **one milestone at a time**. Don't start the next milestone until I confirm the current one works on my phone.
- Ask before adding any third-party library, framework, or build tool.

## Tech stack (keep it simple)
- **Plain HTML, CSS, and JavaScript.** No framework, no build step, no npm. Files are served as-is by GitHub Pages.
- **Hosting:** GitHub Pages from the `main` branch, repo root. App URL: `https://cursorius.github.io/word-deck/`
- **Storage:** IndexedDB (via a small wrapper module in `js/db.js`). All data lives on the phone.
- **Dictionary:** Merriam-Webster first, Free Dictionary API as the fallback (see "Dictionary sources" below).
  - Merriam-Webster Learner's Dictionary (definitions) + Collegiate Thesaurus (synonyms): `https://www.dictionaryapi.com/api/v3/references/{learners|thesaurus}/json/<word>?key=<key>`. Free for personal use, 1,000 lookups/day per key. Code in `js/merriam.js`.
  - Free Dictionary API (Wiktionary): `https://api.dictionaryapi.dev/api/v2/entries/en/<word>`. Returns `meanings[]`, each with `partOfSpeech`, `definitions[]`, and `synonyms[]`. A 404 means the word wasn't found.
- **Offline:** A service worker caches the app shell so reviewing works offline. Lookups need internet.
- **PWA:** `manifest.json` + app icons + Apple meta tags so it installs to the iOS home screen and opens full-screen.
- Use relative paths everywhere (the app lives in a subfolder on GitHub Pages).

## Suggested file structure
```
index.html
manifest.json
sw.js              # service worker
css/styles.css
js/app.js          # navigation / screen switching
js/db.js           # IndexedDB wrapper
js/dictionary.js   # lookups: Merriam-Webster first, then Free Dictionary
js/merriam.js      # Merriam-Webster fetch + parsing (pure parse functions)
js/srs.js          # SM-2 scheduling (pure functions, no UI)
js/review.js       # review screen logic
js/deck.js         # deck list screen logic
js/word.js         # word details sheet (view / edit / delete)
js/stats.js        # streak + reviews per day
js/sheet.js        # open/close the bottom sheets
js/ui.js           # small shared UI helpers
js/backup.js       # build/read backup files (pure)
js/prefs.js        # small settings in localStorage
js/settings.js     # Settings sheet
icons/             # app icons (180x180 apple-touch-icon, 192, 512)
```

## Data model
One record per word:
```js
{
  id: "serendipity",          // lowercase word, used as key
  word: "serendipity",
  partOfSpeech: "noun",
  definition: "The occurrence of events by chance in a happy way.",  // main definition
  synonyms: ["chance", "fluke"],    // up to ~5, may be empty
  source: "merriam-webster",       // or "wiktionary": where the definition came from
  addedAt: 1764200000000,
  lookupCount: 1,                   // bump if I look it up again
  cards: {
    forward: { due, interval, ease, reps, lapses },   // word -> definition
    reverse: { due, interval, ease, reps, lapses }    // definition -> word
    // each card also gets introducedAt (first answered) and lastReview once answered
  }
}
```
- "Main definition" = first definition of the first meaning, skipping definitions that just repeat the word (e.g. run → "To run."); if every definition is a repeat, use the first one anyway. Gather synonyms from that meaning first, then from its definitions; dedupe.
- Looking up a word that's already saved should **not** reset its review progress. Just bump `lookupCount` and show "Already in your deck" instead of the Add button.
- `lookupCount` counts lookups of a saved word; it starts at 1 when the word is added.
- The two directions are scheduled independently, like Anki's "Basic (and reversed card)".

## Spaced repetition (SM-2, Anki-style)
Put this in `js/srs.js` as pure functions so the logic is easy to test.
- New card: `interval = 0`, `ease = 2.5`, `reps = 0`, due now.
- Four answer buttons: **Again / Hard / Good / Easy**.
  - Again: `lapses += 1`, `reps = 0`, `ease -= 0.2` (min 1.3), due in 10 minutes.
  - Hard: `interval = max(1, interval * 1.2)`, `ease -= 0.15` (min 1.3).
  - Good: first rep → 1 day, second rep → 3 days, then `interval * ease`.
  - Easy: like Good × 1.3, and `ease += 0.15`.
- Round intervals to whole days and add slight random fuzz (±5%) for intervals over 3 days.
- Show the next interval on each button (e.g. "Good · 3d").
- Daily limit: at most 20 new cards per day (make this a setting later).
- Decisions made while building (Milestone 4):
  - A "day" rolls over at 4am local time (like Anki). Day-based intervals are due at 4am on that day.
  - Again also sets `interval = 0`, so the next Good restarts at 1 day.
  - Cards due within the next 20 minutes count as due (Anki's "learn ahead"). A card answered Again goes back to the end of the current session.
  - Mixed mode shows at most one direction per word per session (Anki's "bury siblings"), so one side doesn't give away the other.
  - The review mode choice is remembered on the phone.
  - Using the hint in Def → Word mode means the card can only be answered **Again** (the Good button isn't shown, and there's no extra note).
- Decisions made while building (Milestone 5):
  - Easy is always at least 1 day longer than Good (otherwise a new card's Easy, 1 × 1.3, would round to the same 1 day as Good).
  - Hard and Easy also add 1 to `reps`, like Good.
  - The button labels show intervals without fuzz, so the real interval can differ by up to 5%.
  - "New" card = never answered. The daily limit counts cards (each word has two), oldest-added first. A card's `introducedAt` is set the first time it's answered, so the count survives closing the app.
  - Review header: "X due · Y new". Deck rows show a status pill: New / Due / Later today / Tomorrow / In 5d.

## Screens (bottom tab bar, iOS style)
1. **Look Up** — a large search field at top with autofocus. Results show the word, part of speech, main definition, and synonym "chips". Tapping a synonym looks it up (without saving it). An **Add to Deck** button at the bottom of the result saves the word with one tap, then turns into "Added to your deck".
2. **Review** — a header with "X due" count and a mode picker (Word → Def / Def → Word / Mixed). Card front → tap to reveal → answer buttons. In Def → Word mode, offer an optional hint (first letter + length). End with a "Done for today" state.
3. **Deck** — a searchable list of saved words with their due status. Tap to see/edit a card. Swipe or button to delete (with confirm).
4. **Settings** (can live inside the Deck tab) — export the deck as a JSON backup, import a backup, set the new-cards-per-day limit.

## Backup and settings (Milestone 6)
- Settings open from a gear button on the Deck tab, as an iOS-style sheet.
- New cards per day: stepper, 0–100 in steps of 5 (default 20). Stored in localStorage (`js/prefs.js`) and included in backups.
- Export: one JSON file `worddeck-backup-YYYY-MM-DD.json` with `{ app: "WordDeck", format: 1, exportedAt, settings, words }`. On iPhone it opens the share sheet (Save to Files / iCloud Drive); elsewhere it downloads. The file is prepared when the sheet opens, because iOS only allows sharing straight after a tap.
- Import: merges, never deletes. New words are added; for words on both, whichever copy was studied more recently wins, so an old backup can't undo newer progress. Asks for confirmation with counts first. Records are validated field by field; damaged entries are skipped or their cards restart as new.
- The Deck tab shows a "Back up your deck" reminder if there's no backup from the last 7 days.

## Polish (Milestone 7)
- Deck tab: two stat tiles (day streak, cards reviewed today), a search field (matches word, definition or synonyms), and rows you tap to open the word sheet.
- Word sheet: the word, definition, synonyms, each direction's progress (status, interval, times forgotten), date added, lookup count. **Edit Card** changes part of speech, definition and synonyms (comma separated, up to 5) and keeps review progress; the word itself can't be renamed. **Delete Word** asks first, then the row folds away.
- Stats: every answer (any button) adds 1 to today's count in `worddeck:reviewLog` (localStorage, `{ "YYYY-MM-DD": n }`, 4am rollover, ~400 days kept). Streak = days in a row with at least one review; today not reviewed yet doesn't break it. The log is included in backups (`stats.reviewLog`) and merged on import (higher count per day wins).
- Edits set `editedAt`, which counts as activity when merging backups, so an old backup can't undo an edit. A deleted word comes back if you import a backup that has it (import never deletes).
- Animations: answered cards slide off (left for Again, right otherwise); the "Done for today" tick draws itself; sheets slide down when closing. All skipped with Reduce Motion.
- App icon: two stacked cards with "Aa" on an indigo gradient (drawn with Python/Pillow; no source file in the repo).

## Dictionary sources (added after Milestone 7)
- With keys set, a lookup asks Merriam-Webster Learner's (definition) and Thesaurus (synonyms) at the same time. Definition = first short definition (`shortdef`, then `meta.app-shortdef`) that isn't just the word; markup tokens like `{bc}`, `{it}`, `{sx|…}` are stripped; first letter capitalized. Entry choice: exact headword first, then an entry listing the word in `meta.stems` (e.g. "ran" → "run"), then cross-reference entries ("plural of mouse"). Synonyms come from the Thesaurus entry with the same headword and part of speech (`meta.syns`), up to 5.
- Falls back to the Free Dictionary (Wiktionary) when there are no keys, the key is rejected, Merriam-Webster doesn't have the word, or it doesn't answer. The result card always says where the definition came from, and why when it's the fallback.
- A Thesaurus problem only means no synonyms. A wrong key comes back as plain text with status 200, not as an error.
- Keys are typed into Settings (Dictionary section, with a Check Keys button), stored in localStorage (`worddeck:mwLearnersKey`, `worddeck:mwThesaurusKey`). Never in the code on GitHub and never in backups.
- Each saved word records `source`; the word sheet shows "From Merriam-Webster", "From Wiktionary" or "Edited by you". Existing words keep their definitions (use Edit Card to change one).
- Merriam-Webster sends `access-control-allow-origin: *`, so the phone can call it directly.

## Design principles
- Feels native to iOS: system font stack (`-apple-system, system-ui`), large titles, generous spacing, rounded cards, subtle shadows.
- Supports **light and dark mode** via `prefers-color-scheme`.
- Respects safe areas (`env(safe-area-inset-*)`), especially the notch and home indicator.
- Tap targets at least 44×44 px. Make it easy to use one-handed: key buttons sit in the lower half of the screen.
- Smooth, short transitions (card flip, screen change). Respect `prefers-reduced-motion`.
- One accent color, used sparingly. Clean, calm, readable typography: the definition is the hero.
- Friendly empty states and error states (no internet, word not found).

## Milestones
1. **Skeleton** — installable PWA with the tab bar and three empty screens, deployed to GitHub Pages. Include install instructions for iPhone.
2. **Look Up** — dictionary search showing the definition and synonyms, with loading and error states.
3. **Auto-save** — IndexedDB storage; every lookup is saved; the Deck tab lists saved words.
4. **Review** — flip cards in both directions plus Mixed mode, with basic Again/Good grading.
5. **Spaced repetition** — full SM-2 with four buttons, due counts, and the daily new-card limit.
6. **Backup** — JSON export/import. (iOS can clear web app data, so this matters.)
7. **Polish** — animations, edit card, small stats (streak, cards reviewed today), app icon.

## Gotchas to remember
- **Service worker caching:** bump the cache version in `sw.js` on every release, or my phone will keep showing the old version. Mention it in the summary whenever you do.
  - The installed version shows at the bottom of the Settings sheet ("WordDeck · Version 9"), read from the cache name.
  - The service worker downloads files with `cache: 'reload'` (GitHub Pages lets browsers reuse files for 10 minutes, which could otherwise sneak old files into a new version). The app checks for updates whenever it comes back to the front and reloads itself once when a new version takes over.
- iOS only keeps home-screen web app data reliably if the app is opened from the home screen icon, not a Safari tab.
- Test layouts at iPhone width (~390px) first.

## Later ideas (not scheduled yet)
- (Done: richer definitions via Merriam-Webster Learner's, see "Dictionary sources".)

## Progress log
(Claude: append a one-line entry here at the end of each milestone.)
- 2026-12-03 — Milestone 1 (Skeleton) built: installable PWA, tab bar, 3 empty screens, service worker (cache worddeck-v1). Confirmed working on phone.
- 2026-12-03 — Milestone 2 (Look Up) built: dictionary search, result card with synonym chips, loading skeleton, not-found/offline/error states (cache worddeck-v2). Confirmed working on phone.
- 2026-12-03 — Milestone 3 (Auto-save) built: IndexedDB storage (js/db.js), every successful lookup saved with forward/reverse cards, "Saved"/"Already in your deck" note, Deck tab lists words newest first (cache worddeck-v3). Confirmed working on phone.
- 2026-12-03 — Change: lookups no longer auto-save; one-tap "Add to Deck" button on the result card instead (cache worddeck-v4). Confirmed working on phone.
- 2026-12-04 — Milestone 4 (Review) built: flip cards in Word → Def, Def → Word and Mixed modes, hint (first letter + blanks + letter count), Again/Good grading saved to IndexedDB, "X due" count, "Done for today" state (cache worddeck-v5). Confirmed working on phone.
- 2026-12-04 — Change: using the hint makes Again the only answer (cache worddeck-v6). Confirmed working on phone.
- 2026-12-04 — Milestone 5 (Spaced repetition) built: Again/Hard/Good/Easy with next interval on each button, 20 new cards/day limit, "X due · Y new" header, due status on Deck rows; includes the hint → Again-only change (cache worddeck-v7). Confirmed working on phone.
- 2026-12-04 — Milestone 6 (Backup) built: Settings sheet from the Deck tab gear with new-cards-per-day stepper, JSON export via the iOS share sheet, merging import with confirmation, 7-day backup reminder (cache worddeck-v8). Confirmed working on phone.
- 2026-12-09 — Fix: phone wasn't picking up v8. Install now bypasses the browser's HTTP cache, update check on resume, auto-reload on new version, version shown in Settings (cache worddeck-v9). Confirmed working on phone.
- 2026-12-09 — Milestone 7 (Polish) built: streak + reviewed-today tiles, Deck search, word sheet with edit and delete, card slide/tick/sheet animations, new app icon; stats included in backups (cache worddeck-v10). Confirmed working on phone. All 7 milestones done.
- 2026-12-09 — Change: Merriam-Webster Learner's definitions + Thesaurus synonyms with your own keys (Settings › Dictionary, Check Keys), Free Dictionary fallback with a note on the result card, `source` saved per word (cache worddeck-v11). Awaiting phone test.
