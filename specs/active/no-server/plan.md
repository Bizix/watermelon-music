---
status: implementing
created: 2026-12-28
---

# Technical Plan: Watermelon Music without a server

## Architecture Approach

There are two parts joined only by public JSON files.

- **Daily job (`jobs/`, Release 1).** One Node 24 command reads the pages, builds the files and exits. A GitHub Actions workflow runs it, publishes to GitHub Pages and keeps its data on `chart-data`. It replaces Puppeteer, the database and the 24-hour cache in `backend/src/services/`.
- **Site (`frontend/`, Release 2).** The Vue app reads chart files, keeps playlists in `localStorage` and talks to Spotify from the browser. Plain TypeScript modules in `src/lib/` hold all rules and storage, so they are tested without a screen. Components only show state and call them.

The rules that move from the old code, and where they come from:

| Rule | Source read | New home |
| --- | --- | --- |
| Melon page selectors and movement | `backend/src/services/scraper.js` | `jobs/src/melon.js` |
| Chart date | New. The old code never reads it. Seen on the real pages on 2026-12-28 | `jobs/src/melon.js` |
| Genre codes and names | `frontend/src/views/ChartView.vue`, `backend/src/services/scraperService.js` | `frontend/src/data/genres.json` |
| Artist names in English | `backend/src/utils/artistTranslations.js` | `frontend/src/data/artistNames.json` |
| Surname spellings | `backend/src/utils/artistUtils.js` | `jobs/src/artistMatch.js` |
| YouTube search words | `backend/src/api/youtubeService.js` | `jobs/src/youtube.js` |
| Spotify search variants | `backend/src/utils/queryUtils.js`, `backend/src/api/spotifyService.js` | `frontend/src/lib/spotifyExport.ts` |
| Playlist actions | `frontend/src/api/playlistStore.ts`, `frontend/src/composables/usePlaylist.ts` | `frontend/src/lib/playlistStore.ts` |
| Lyrics addresses | `lyricsLinks.ts` on `feat/lyrics-links` | `frontend/src/lib/lyricsLinks.ts` |

### Is this overengineered?

- **Data branch:** needed because links, the daily search count and the last good charts must survive between runs. Committing to `main` would redeploy the site every day, and a database is what this work removes.
- **GitHub Pages as well as the branch:** reading raw files straight from the branch would drop a step, but GitHub limits and caches raw reads and does not offer them as hosting. D1 also names Pages.
- **New packages:** `htmlparser2`, `css-select` and `domutils` for the job, because reading HTML with patterns breaks easily. They replace `cheerio`, which is built on the same packages but still requires versions with known security faults (A9). `es-hangul` for romanizing: it has no dependencies and is maintained. The current `aromanize` was tried on the same 12 words and got 같이 and 좋아 wrong, and `es-hangul` got all but one (없어) right. `@tailwindcss/vite` replaces the Tailwind command and the committed `output.css`. `@vue/test-utils` and `happy-dom` are for tests only. Nine site packages leave.
- **No state library, dialog library or Spotify library.** Browser `<dialog>`, one small store and short functions cover the need.

## Domain Placement

- `jobs/` is a separate package at the root, because it never ships to the browser and has its own dependency.
- Shared lists sit in `frontend/src/data/`, inside the folder Vercel builds. The job reads them by relative path. This is the only link between the two packages.
- `frontend/src/api/` goes away: nothing in it is an API any more.

## Key mechanics

### Files the job keeps

The `chart-data` branch holds only these:

- `charts/<code>.json`, the only folder that is published: `{ "version": 1, "genre", "chartDate": "YYYY-MM-DD", "fetchedAt": ISO time, "songs": [{ "rank", "movement": { "type": "same" | "new" | "up" | "down", "by"? }, "songNumber": text, "title", "secondTitle"?, "artist", "album"?, "art"?, "youtubeId"? }] }`. Missing values are left out.
- `state/links.json`: `{ "searches": { "day": Pacific date, "count" }, "songs": { "<songNumber>": { "youtubeId"?, "checkedAt"?, "searchedAt"? } } }`.
- `state/titles.json`: `{ "<songNumber>": { "apple"?: text, "checkedAt" } }`.
- `vercel.json` and `frontend/vercel.json`, both with `git.deploymentEnabled` set to `false`, so this branch never deploys whichever folder Vercel uses as root.

Every file is written to a temporary name and then renamed, so a stopped run leaves no half file.

### One run of the job

`runJob(options)` in `jobs/src/run.js` takes the data folder, mode (`scheduled` or `manual`), forced genre, `lastTry`, `fetch`, clock, wait function and key. It returns `{ changed, failedGenres, problems }`.

1. At the start of the run, use the date two days ago before 14:00 in Seoul and yesterday from 14:00 onward.
   A chart dated that day or later is current.
   Fetch all 15 genres for a manual run and only missing or outdated charts for a scheduled run.
   If none are due, return unchanged.
2. Fetch each page in list order with a 3 second pause, a 20 second limit and one retry after a network error or a 5xx answer. The client name is `chart-job/1.0`. The forced genre counts as failed without a request.
3. Read and check the page (AC3). The chart date is the text of `.yyyymmdd .year`, in the form `2026.12.28`. A bad one is recorded and its file is not touched. After the last page, charts with the same song numbers in the same order are all refused, because nothing tells which genre the page belongs to. Only charts that passed the other checks in this run are compared.
4. If at least one chart was accepted, fill links and titles for the accepted charts, then write those charts.
5. With `lastTry`, report every genre that is still not current.

One failed step for one song never stops the run.
An unexpected error in link or title filling is recorded as a problem, and the charts are written with what is known. A kept chart with an empty song counts as damaged and is fetched again. A links file without a whole search count counts as damaged, because the daily limit would not hold. A damaged file in `state/` or a damaged corrections file fails the run, is left as it is, and does not stop the others.

### Links

In this order:

1. **Recheck:** ask `videos.list` for up to 50 IDs per call, for links in a kept or new chart that were checked 25 or more days ago. Only an ID missing from a complete 200 answer is dead. Removing it also clears the song's `searchedAt`, so it can be searched for in the same run. An answer with none of 10 or more IDs counts as unavailable, so it stops links for this run and keeps them all. The 5-day margin keeps AC9 true when runs are missed.
2. **Drop** entries for songs in no chart: one with a link when its `checkedAt` is 30 days old, and one without a link when its `searchedAt` is.
3. **Search** songs without a link, in genre order, leaving out those whose last search found nothing less than 30 days ago, while today's Pacific count is under 90. The count rises and `links.json` is saved before each request, so a stopped run cannot lose it. Words are title, artist and `music video`, as today.

The key goes in the `X-Goog-Api-Key` header.
Answers are sorted into three kinds: limit reached (stop, not a failure), key refused or impossible to send, such as one with a line break inside (stop, run fails), and anything else (stop links for this run, not a failure). A refusal of one search alone (status 400) skips that song and is reported. Three in a row stop the searches.
Errors are logged as a status and a reason code only, never as a request object.

### Second titles

`secondTitle(song, { corrections, apple })` in `jobs/src/titles.js`:

1. Remove credits and version notes. If the rest has no Hangul, Japanese or Chinese characters, or has a Latin title in brackets, return nothing. Text in brackets after a Latin title does not count (A10).
2. Return the entry in `jobs/corrections/titles.json`, if any.
3. Return the stored Apple title. If there is none, or the last empty answer is 30 days old, ask Apple's US store once, at least 3.1 seconds after the previous request. Take the first result whose artist matches (A2), that is not another version, and whose own title has no Hangul.
4. Otherwise romanize the title outside its brackets. Without Hangul there, return nothing.

Three Apple failures in a row stop Apple for the run without storing empty answers.
The first run asks about roughly 800 songs and takes about 45 minutes, so the workflow limit is 90 minutes. Link and title filling stop after 70 minutes and the charts are written with what is known.
Entries for songs in no chart are dropped 30 days after their last check.

Romanizing uses `romanize` from `es-hangul`.
`jobs/src/artistMatch.js` compares artists as A2 says: a Latin name in Melon's text, `artistNames.json`, or equal consonant patterns, also spelled syllable by syllable, that treat l/r, g/k, d/t, b/p and j/ch as the same and allow the surname spellings.

### Workflow

`.github/workflows/daily-charts.yml`:

- Runs at `17 5 * * *` and `17 11 * * *` UTC and by hand, with an optional genre to fail. `lastTry` is true when `github.event.schedule` is the second time.
- One concurrency group without cancelling, so runs wait for each other. The forced genre reaches the command through an environment variable, not inside the script text.
- Permissions are `contents: write`, `pages: write` and `id-token: write`, in the `github-pages` environment. Actions are pinned to full commit IDs.
- Steps:
    1. Check out `main`.
    2. Get `chart-data` into a separate folder. `git ls-remote --exit-code` tells a missing branch (create it) from a failed request (stop).
    3. Run `npm ci` in `jobs/`. Then, as a separate step, run the job. Only that second step receives the key.
    4. Even if the job step failed, commit and push `state/` and the two `vercel.json` files. This keeps the search count even if publishing fails.
    5. If charts changed, copy `charts/` into an empty publish folder and upload that parent folder to Pages. Files are then served at `<Pages address>/charts/<code>.json`, and `state/` and the settings files are not published.
    6. If publishing fails, wait 30 seconds and retry once with the same upload.
       Commit and push `charts/` only if either attempt succeeds.
       If both attempts fail, the run fails and the branch keeps the old charts (AC5).
    7. The job step ends as failed if it reported failed genres or problems that count as failures. The later steps still run, and GitHub then marks the whole run as failed.
- Pushes are ordinary commits, never forced, by the workflow's own GitHub account.

`frontend/vercel.json` on `main` also gets `"git": { "deploymentEnabled": { "chart-data": false } }`.

### Reading charts on the site

`frontend/src/lib/chartFile.ts`:

- `loadChart(code, signal)` reads `<CHART_BASE_URL>/charts/<code>.json` with a 15 second limit and `cache: "no-cache"`.
- `parseChart(data)` rebuilds the chart field by field from unknown input. A bad file shape or a bad song number, title, artist or rank fails the chart. A bad art address or video ID is dropped.
- `isLate(chart, now)` is true after 48 hours.
- The chart screen aborts the previous request on each genre change and ignores any answer that is not for the current genre.

`CHART_BASE_URL` has the public Pages address as its default in `src/config.ts`. `VITE_CHART_BASE_URL` can replace it for tests.

### Playlists

`frontend/src/lib/playlistStore.ts` is the only code that touches the `watermelon.playlists.v1` key.
The value is `{ "version": 1, "playlists": [{ "id": random UUID, "name", "songs": [saved song] }] }`.
A saved song has the chart song's fields without rank and movement.

- Every change reads storage again, applies one action and writes at once, in one synchronous call. Actions name songs and playlists by ID, and a move names the song it goes before, so a change made in another tab is kept. No target song, or one that is gone, means the end of the list.
- Every action returns success or one of `blank-name`, `missing`, `unreadable`, `storage`. The memory copy changes only after the write works. `missing` for a playlist shows the unknown playlist message, and for a song it only refreshes the list.
- `removeSong` returns the song and its place, and `restoreSong(playlistId, song, index)` puts it back there, or at the end if the list is shorter. It does nothing if the song is already there or the playlist is gone.
- The `storage` event reloads the memory copy. `usePlaylists.ts` exposes it as one shared reactive list.
- Reading checks every field with the same function as backup files. Bad data sets the `unreadable` state, which blocks writes until `startAgain()`. `rawData()` returns the stored text for the download button.
- If the browser blocks `localStorage`, the list shows as empty and every write returns `storage`. Only text that was read and fails the check sets `unreadable`. Tests cover both.
- `refreshVideos(songs)` copies newer video IDs from a loaded chart and writes only if something changed. A failure here is silent, because the visitor did nothing.

`frontend/src/lib/backup.ts` makes and reads backup files: `{ "app": "watermelon-music", "version": 1, "playlists": [...] }`. Playlist IDs are left out, and every loaded playlist gets a new one, so a numbered copy never shares an ID. A file over 20 MB is refused by its size before it is read. The whole file is checked before one single write.
`frontend/src/lib/songList.ts` makes the copied text and the CSV. A risky first character gets a leading apostrophe.

### Spotify

`frontend/src/lib/spotifyAuth.ts`:

- `startSignIn(returnTo)` makes the verifier and state, saves them in `sessionStorage` and goes to Spotify. The return address is `<site address>/callback`.
- `finishSignIn(query)` compares the state, removes it, swaps the code for a token and returns where to go. It saves the access token and expiry only.
- `returnTo` is a playlist ID, never an address, so a changed value cannot send the visitor to another site.

`frontend/src/lib/spotifyExport.ts`:

- `exportPlaylist(playlist, onProgress)` finds each song with at most two searches (title and artist, then the English artist name or second title). Each search returns up to 10 results.
    - Titles and artists are compared without case, spaces and punctuation. If that leaves nothing, the original text is compared. An empty text never matches.
    - Anything doubtful must end as a half match, so it is listed for checking and never added silently as a full match.
    - The titles match only if the whole titles are equal, brackets included. `Inst.` reads as `Instrumental`, `Ver.` as `Version` and `Pt.` as `Part`. There are two exceptions:
        1. **Credits:** a `feat.`, `ft.` or `prod.` part in brackets or at the end is left out of the comparison if it holds no version word. Every `feat.` or `ft.` name in one title must then be in the other title's credit or among the other song's artists.
        2. **Translated title:** a title made of a part with Korean, Japanese or Chinese characters and one bracket in Latin letters also matches a title equal to the bracket's text, if it holds no version word.
    - Version words count anywhere in a title: inst, instrumental, remix, mix, ver, version, live, acoustic, edit, demo, mr, karaoke, remaster, remastered, ost, sped up, slowed, unplugged, 버전, 라이브, 리믹스, 어쿠스틱, 연주곡, 반주, and part, pt or vol with a number.
    - The second title never makes the titles match, because it can be wrong or romanized. It only serves as search words. A song found that way by the right artist is a half match.
    - Artist texts are split at `,`, `&`, ` x `, `feat.` and `with`, and the whole text is kept as one more name. The artist matches if any Spotify artist equals any of the song's names: the whole name, the part outside its brackets, the part inside them, or the `artistNames.json` name of any of these.
    - Both make a full match, one makes a half match, and neither makes no match (A6).
    - The second search runs only if the first has no full match. The song then takes the first full match from either search, otherwise the first half match, otherwise it is not found. Among matches of the same kind, one that is not instrumental or karaoke comes first, then the first search, then Spotify's order.
    - A half match is added like any other song. Its title and artists on Spotify are kept for the `Please check` list and shown as plain text.
    - This comparison is the module's own and shares only the name list with the job.
- It then saves progress in `sessionStorage` under `watermelon.export.<playlist ID>`, so a stopped export of one playlist never affects another: song addresses, not found songs, songs to check with the Spotify title and artists, Spotify playlist ID and link, and the next position. It creates the playlist, adds groups of 100 and saves the position after each confirmed group.
- A module-level lock makes a second press return the running export.
- 401 returns `expired` and 403 returns `refused`, with one exception. A 404 on the saved playlist, or a 403 while adding to a playlist that was saved before a new sign-in (another account), clears the progress and returns the general failure. `Try again` then starts a new export. 429 waits up to 30 seconds.
- After signing in, the callback opens the playlist with a one-time flag in `sessionStorage`, and the export continues by itself. A reload does not start it again.

### Blocked storage outside playlists

Every other use of browser storage is guarded, because it can throw.
The theme then follows the device, and the switch works until the page closes.
Spotify sign-in and export stop before leaving the site and show the storage message from `decisions.md`.

### Screens

Routes are `/`, `/playlists`, `/playlists/:id` and `/callback`. Any other address goes to `/`.
`App.vue` drops `:key="$route.fullPath"`, so the playlist list stays in place when another playlist opens.
The page itself scrolls. `<main>` loses `overflow-hidden` and `backdrop-blur-sm`, because they would stop the bar from sticking and would clip menus. The outer `overflow-x-hidden` becomes `overflow-x-clip` for the same reason, there and on `body`.
Menus are rendered under `<body>` with `<Teleport>`.

The chosen genre is in the address (`/?genre=GN0100`), changed with `replace` so that Back does not step through genres. An unknown code shows Top 100. `router.ts` restores the scroll position on Back once the chart or playlist has rendered.

- `SongRow.vue` serves charts and playlists. Slots hold the parts that differ (rank and Save, or drag handle and menu).
- `ChartView.vue` keeps one bar with `GenreSelector.vue` and the chart date fixed at the top while scrolling. The chosen genre carries `aria-pressed` or the native selected state.
- `PlaylistList.vue` shows the search field from 8 playlists up.
- `PlaylistPanel.vue` opens YouTube with `youtubePlaylistUrl(songs)` from `songLinks.ts`: the first 50 songs with a video, or nothing, which disables the action. It uses the same `watch_videos` address as `PlaylistControls.vue` today.
- `PopupMenu.vue` places Save, lyrics, song and playlist menus with fixed positioning and moves them inside the screen. It handles arrow keys, Escape and focus return.
- `AppDialog.vue` wraps `<dialog>` with `showModal()`, which keeps focus inside and closes with Escape.
- `MessageRegion.vue` shows messages in a live region. The Undo message stays 8 seconds and pauses while it has focus or the pointer.
- `StatePanel.vue` is the one style for loading, empty and failed.
- Colours are CSS variables in `input.css` for light and `.app-dark`. They replace the `--p-*` variables. A short script in `index.html` sets the class before the first paint. `useDarkMode.ts` follows the device setting until `theme` is stored.

## Files to Create

| File | Purpose |
| --- | --- |
| `frontend/src/data/genres.json` | The 15 genre codes and names |
| `frontend/src/data/artistNames.json` | English artist names |
| `jobs/package.json`, `jobs/package-lock.json` | Job package: `htmlparser2`, `css-select`, `domutils`, `es-hangul`, Node 24, `npm test` |
| `jobs/src/melon.js` | Fetch, read and check a chart page |
| `jobs/src/files.js` | Read and write charts and state safely |
| `jobs/src/youtube.js`, `jobs/src/links.js` | YouTube requests and link rules |
| `jobs/src/artistMatch.js`, `jobs/src/titles.js` | Second titles |
| `jobs/src/run.js`, `jobs/src/cli.js` | The whole run, and its command |
| `jobs/corrections/titles.json` | Manual title corrections, empty at first |
| `jobs/tests/*.test.js`, `jobs/tests/samplePage.js` | Tests and an invented Melon page |
| `jobs/README.md` | Commands, corrections, forced failure, what a failed run means, repairing a stored file. For Release 1 also the owner's exact steps: Pages, failure emails, a new key and the Vercel root folder check |
| `.github/workflows/daily-charts.yml` | Schedule, publishing and storage |
| `frontend/src/lib/chartFile.ts`, `songLinks.ts`, `playlistStore.ts`, `backup.ts`, `songList.ts`, `spotifyAuth.ts`, `spotifyExport.ts`, each with a test | Site rules |
| `frontend/src/composables/usePlaylists.ts`, `useMessages.ts` | Shared state for screens |
| `frontend/src/components/SongRow.vue`, `PopupMenu.vue`, `SaveMenu.vue`, `AppDialog.vue`, `MessageRegion.vue`, `StatePanel.vue`, `PlaylistList.vue`, `PlaylistPanel.vue` | New screens |
| `frontend/src/views/*.test.ts` | Screen tests |

## Files to Modify

| File | Change | Risk |
| --- | --- | --- |
| `frontend/vercel.json` | Ignore `chart-data` (Release 1) | medium |
| `frontend/package.json`, `package-lock.json`, `vite.config.ts` | First add the Tailwind plugin and test tools, and drop `build:css` with `@tailwindcss/cli`. Remove the other eight old packages last, with the old code and their `manualChunks` branches | medium |
| `frontend/tsconfig.app.json`, `src/vite-env.d.ts`, `.env.example`, `src/config.ts` | Remove Supabase and backend names, add the new ones | low |
| `frontend/index.html`, `src/input.css`, `src/main.ts` | Theme before first paint, colour variables, no PrimeVue | medium |
| `frontend/src/App.vue`, `src/router.ts`, `src/components/AppHeader.vue`, `GenreSelector.vue` | No login, new routes, scroll restoring, always visible navigation, genre list from the file. `<main>` no longer clips or blurs | medium |
| `frontend/src/composables/useDarkMode.ts` | Follow the device until switched | low |
| `frontend/src/lib/lyricsLinks.ts` and its test | `songNumber` field and the D-table labels | low |
| `frontend/src/views/ChartView.vue`, `PlaylistsView.vue`, `CallbackView.vue` | Rewritten | high |
| `.gitignore` | Add `/jobs/node_modules` in Release 1. In Release 2, remove the old `node_modules` entries and replace the two `.env` lines with `.env` and `!.env.example`, so a leftover `backend/.env` stays ignored | medium |
| `README.md`, `docs/README.md`, `AGENTS.md` | Describe the new version. `docs/README.md` holds the Spotify and Vercel setup steps. The one-time Render steps go in the task record instead | low |

**Deleted in Release 2:** `backend/`, `database/`, root `node_modules/`, `package.json` and `package-lock.json`, `scripts/start-all.js`, `docs/API_DOCS.md`, `frontend/README.md`, `frontend/src/api/`, `src/output.css`, `src/lib/supabaseClient.ts`, `src/lib/emitter.js`, `src/composables/usePlaylist.ts`, `useScrollIndicator.ts`, `src/components/modals/`, `Modal.vue`, `LoadingSpinner.vue`, `ScrollIndicator.vue`, `SongCard.vue`, `PlaylistSongCard.vue`, `PlaylistItem.vue`, `PlaylistControls.vue`, and assets and icons nothing uses.
Packages removed: `@headlessui/vue`, `@primeuix/themes`, `@supabase/supabase-js`, `axios`, `mitt`, `primeflex`, `primeicons`, `primevue` and `@tailwindcss/cli`.

## Risk Assessment

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| Melon refuses GitHub's servers | Medium | Release 1 proves it first. Work stops and the owner chooses (D15) |
| Melon changes its page | Medium | Checks refuse bad charts, old files stay, the run fails and GitHub emails the owner, if that notice is on (setup step) |
| A push to `chart-data` starts a Vercel build | Medium | Setting on both branches, checked after the first run. Fallback: Vercel's own "Ignored Build Step" setting |
| YouTube key leaks | Low | Header only, one step only, errors logged as codes, a test searches output for the key |
| Two tabs write in the same instant | Low | Read and write happen in one synchronous call. The remaining gap is accepted |
| Spotify adds a group but its answer is lost | Low | The group may be added twice on retry. Checking first would need another permission, which D6 rules out |
| Wrong English title | Medium | Artist must match, and the corrections file fixes the rest |
| Render deploys after `backend/` is deleted | Certain if left on | Turn off its automatic deploys before Release 2 lands |
| Release 2 has a serious fault | Low | Fix it with a new deployment. Returning to the previous one is not enough, because the old site needs the Supabase project, which can no longer be resumed |

## Dependency Order

1. Shared lists, then the job's reader, links, titles, whole run and workflow.
2. Owner setup, then Release 1 lands. Schedules and manual runs only work once the workflow is on `main`.
3. Three good scheduled days and one forced failure. `chore/frontend-deps` and `feat/lyrics-links` land meanwhile.
4. New site packages and styles, with the other eight old packages still in place so the site keeps building. Then `src/lib/` modules, shared components, charts, playlists, and Spotify.
5. Clean-up, after nothing refers to the old code, in this order: delete the files, uninstall the old packages, remove old names from `src/config.ts` and `src/vite-env.d.ts`, build, then update the documents. New names are added to those two files earlier, beside the old ones.
    - The interactive session makes every deletion in "Deleted in Release 2" itself, single files as well as folders, with `git rm` on named paths. The root folders need the owner's approval first.
    - `git rm` removes only tracked files, so a local `.env` is never touched.
    - No unattended worker deletes a file, so no delete command is declared below.
    - If a replaced component stops the type check before then, the session deletes it in the row that replaced it.
6. Full checks and `/click-through`, then Release 2 lands.

Release 2 is built on a new branch from `main` after step 3.

## Deploy prerequisites

- **Environment:** Node 24 for GitHub Actions and Vercel. The Vercel root folder must be `frontend/`; confirm it in Vercel.
- **Server, before Release 1:** GitHub Pages turned on with "GitHub Actions" as its source. The owner's GitHub emails for failed Actions runs turned on.
- **Server, before Release 2:** the site's `/callback` address and `http://127.0.0.1:5173/callback` in Spotify's dashboard, and up to 5 people added. The local address is for the connected test before landing, with the dev server started on `127.0.0.1` and the client ID set locally. Check Spotify's current address rules when adding it, because it refuses `localhost`. Automatic deploys turned off in Render.
- **Server, after Release 2 is checked:** the Render service turned off and unused settings removed from Vercel and Render. Supabase stays until the owner decides separately.
- **Env vars:** `YOUTUBE_API_KEY` in GitHub's secrets, before Release 1 lands. It is a new key made only for this job, limited to YouTube Data API v3 and without application restrictions. The old server keeps its own key, and keys in one Google project share the limit of 100 searches a day. `VITE_SPOTIFY_CLIENT_ID` in Vercel (public), before Release 2 lands, because the build reads it. `VITE_CHART_BASE_URL` is optional. Removed after Release 2 is checked: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE_URL`.
- **While building Release 2, until row 18:** the old code needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to start. The interactive session sets invented placeholder values in the shell that starts the dev server, with a local address that answers nothing. For the connected test in row 25 it sets `VITE_SPOTIFY_CLIENT_ID` the same way and starts the server on `127.0.0.1`. No `.env` file is opened or changed.
- **Migrations:** none. No live database change.
- **User-visible effects:** Release 1 has none. Release 2 removes sign-in and old playlists, and adds `/playlists/<id>` addresses. No emails are sent.

## Execution commands

### Commands

| Pattern | Rows | Runner | Why |
| --- | --- | --- | --- |
| `npm --prefix jobs install *` | `T2` | implementer | Create the lockfile |
| `npm --prefix jobs ci` | `T2`, `T22`, `T25` | implementer | Clean install |
| `npm --prefix jobs test` | `T2`, `T3`, `T4`, `T5`, `T22`, `T25` | implementer | Job tests are not in Project facts yet |
| `npm --prefix frontend install *` | `T9` | implementer | Add the Tailwind plugin and test tools |
| `npm --prefix frontend uninstall *` | `T9`, `T21` | implementer | Remove the Tailwind command, then the old packages |
| `npm --prefix frontend ci` | `T9`, `T21`, `T25` | implementer | Clean install for AC57 |
| `npm --prefix frontend run build` | `T9`, `T10`, `T11`, `T12`, `T13`, `T14`, `T15`, `T16`, `T17`, `T18`, `T19`, `T20`, `T21`, `T25` | implementer | Type check and build |
| `npm --prefix frontend test` | `T9`, `T10`, `T11`, `T12`, `T13`, `T14`, `T15`, `T16`, `T17`, `T18`, `T19`, `T20`, `T21`, `T25` | implementer | Full site tests |

The interactive session starts the dev server itself for `T9`, `T15`, `T16`, `T17`, `T18` and `T25`, because it needs settings from the shell (see "Deploy prerequisites") and a declared command cannot set them. Workers use the running server.

### Gate rows

| Row | Action | Baseline dir | Extra exit-0 commands |
| --- | --- | --- | --- |
