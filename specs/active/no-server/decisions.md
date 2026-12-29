---
status: confirmed
route: full
created: 2026-12-28
author: "Claude, design session with the project owner"
---

# Decisions: replace Supabase and the backend with daily chart files

## Destination

Watermelon Music becomes a plain website that reads chart files made once a day.
A scheduled GitHub job reads the 15 Melon charts, adds YouTube links and readable titles, and publishes the files.
There is no server, database or login.
Visitors save playlists in their own browser, back them up to a file, and take them out through Spotify, YouTube or a song list.
The approved UI and functionality improvements ship with it.
Deleting the old Supabase data is not part of this work.

## Decisions

### D1: Daily chart files from Melon

- **Decision:** A GitHub Actions job fetches all 15 Melon day charts once a day with plain requests and an HTML parser, no browser. It keeps its results on a separate `chart-data` branch and publishes them to GitHub Pages in the same run. The site on Vercel reads those files.
- **Rationale:** Files cannot spin down, cost nothing, and failed runs keep the previous files. The user chose Melon.
- **Rules out:** Apple's chart, a Vercel function with storage, any always-on server, Puppeteer, and automated commits to `main`.

### D2: Daily timing

- **Decision:** The job runs at 10:17 PM Vancouver time (2:17 PM in Seoul), with a second try 6 hours later that does nothing if every chart is already current. It can also be started by hand.
- **Rationale:** One update a day matches today's 24-hour rule, and a second try covers a skipped or failed run.
- **Rules out:** Hourly charts and refreshes started by visitors.

### D3: A bad fetch never replaces a good chart

- **Decision:** A chart is accepted only with at least 90 songs, unique ranks, and a title, artist and song number on every row. A chart that fails keeps its previous file, the other charts still publish, and the run is marked failed.
- **Rationale:** Today an empty result can blank a chart.
- **Rules out:** Publishing partial charts or stopping all 15 because one failed.

### D4: Chart date and late charts

- **Decision:** Every chart shows its Melon date. If its last successful fetch is more than 48 hours old, a notice says the latest chart is delayed. GitHub emails the user when a run fails.
- **Rationale:** An old chart with an honest date is more useful than none.
- **Rules out:** Hiding old charts, and building our own alert service.

### D5: YouTube links

- **Decision:** The job finds every link itself. It searches only for songs without a link, Top 100 first, within YouTube's limit of about 100 searches a day. Stored links are rechecked within 30 days and dead ones replaced. A song without a link opens a YouTube search.
- **Rationale:** The Supabase project can no longer be resumed, so its links cannot be copied. All links are found after about 15 days.
- **Rules out:** Copying links or any other data from Supabase.
- **Changed 2026-12-28:** RELAYED BY COORDINATOR, quoting the user: "scratch that, skip supabase". Before, existing links were copied from Supabase once.

### D6: Spotify

- **Decision:** Keep export for the user and up to 5 people added by hand in Spotify's dashboard. Sign-in runs in the browser with no secret, asks only to create private playlists, and lasts for that browser session. Songs are matched at export time and added in groups of up to 100. The result lists songs that were not found. The Spotify link on each song opens a Spotify search.
- **Rationale:** The user wants export and has Premium. Matching at export keeps Spotify data out of the chart files.
- **Rules out:** Public export for everyone, stored Spotify tokens on our side, exact Spotify track links on the chart, and more than one Spotify app registration.

### D7: Ways out for everyone else

- **Decision:** Every playlist can be copied as text, downloaded as a CSV file, or opened on YouTube (first 50 songs that have a video). Someone Spotify refuses sees these options in the message.
- **Rationale:** They need no account and no approval.
- **Rules out:** Showing only a Spotify error.

### D8: Playlists live in the browser

- **Decision:** Playlists are saved in this browser, open to everyone, with no login. Each entry keeps its own title, artist, album, art and links, keyed by Melon song number, so a song that leaves the chart still shows. Two open tabs stay in step.
- **Rationale:** It removes accounts and stored personal data.
- **Rules out:** Sync between devices, share links in this version, and carrying over old playlists (the user chose to start fresh).

### D9: Backup and storage failures

- **Decision:** "Download my playlists" saves one file and "Load playlists" adds its contents. Loading never overwrites: a playlist with a used name gets a number, and an identical playlist is skipped. A damaged or foreign file changes nothing. If storage is full or blocked, the change is refused with a message and existing playlists stay intact. Unreadable saved data is never overwritten silently.
- **Rationale:** Browser storage is the only copy, so failures must be visible.
- **Rules out:** Replace-all restore and silent failures.

### D10: Readable titles

- **Decision:** The Korean title stays first. A smaller second line shows the official English title from Apple's free US search when the artist also matches, otherwise a romanized title. Titles that already read in Latin letters get no second line. The job stores results by song number, stays under 20 searches a minute, and accepts a small list of manual corrections.
- **Rationale:** 657 of 1,298 current songs have no English in the title. Apple's top answer was the right song for all 6 songs tried.
- **Rules out:** Romanized-only titles, paid translation, and showing a guessed English title when the artist does not match.

### D11: Look

- **Decision:** Version D. Desktop rows are about 64 px, with YouTube, Spotify, a lyrics menu and Save on one line. Phone rows are about 72 px: tapping the art opens YouTube, and tapping the row shows YouTube, Spotify and lyrics. Save is a labelled `Save` or `Saved` button on desktop. On phones it is a 44 px `+` or tick with no visible word, named `Save <title>` or `Saved: <title>` for screen readers. On desktop the playlist list sits beside the open playlist; on a phone they are separate screens. Charts and Playlists are always visible in the header. The genre control and chart date stay at the top while scrolling.
- **Rationale:** The user chose it from four working versions. The compact row cut phone titles too short, and the mix keeps one tap to YouTube on both. **Departure from the approved UI improvement 6,** which asked for a labelled Save button for everyone: the word is dropped on phones to leave room for titles.
- **Rules out:** Compact rows on phones and the album grid.

### D12: Dark theme

- **Decision:** Finish it on every screen. It follows the device setting until the visitor uses the switch.
- **Rules out:** Launching light only, or half dark.

### D13: Removing, ordering and naming

- **Decision:** Removing a song happens at once with Undo for about 8 seconds. Deleting a playlist asks first, in the middle of the screen. A new order saves by itself, and each song's menu has Move up and Move down. Each open playlist has its own address, so Back works. Clicking a name opens the playlist; Rename is in its menu.
- **Rationale:** It fixes the off-screen confirmation, lost order and accidental renames.
- **Rules out:** The Save Order button.

### D14: Messages and accessibility

- **Decision:** One message style covers saved, failed and empty, with Try again where it helps. Main green is the darker shade (rgb 0, 120, 2) in light, with readable contrast in both themes. Touch targets are 44 px, every icon has a name, and everything works by keyboard.
- **Rules out:** Blank pages, silent failures and icon-only controls without names.

### D15: Two releases

- **Decision:** Release 1 adds only the daily job. The site does not change. It must run well for 3 days in a row, including one forced failure that keeps the old files. Release 2 replaces the whole site at once and removes login, settings and everything listed in D18.
- **Rationale:** No users exist, so fewer releases are safe, and the job proves that Melon answers GitHub before the site depends on it.
- **Rules out:** Three or more releases, a bridge between old and new song numbers, and a notice period. If Melon refuses GitHub's servers, work stops and the user chooses another place to run the job.

### D16: Order of work

- **Decision:** `chore/frontend-deps` and `feat/lyrics-links` land first. The new song row reuses the lyrics links from the second one and shows them in playlists too.
- **Rules out:** Building Release 2 in parallel with those branches.

### D17: Tests

- **Decision:** Automated tests cover the chart reader and its checks, link and title filling, playlist storage and backup, Spotify export, and failed screens. They use saved or invented samples and never call Melon, YouTube, Apple or Spotify.
- **Rationale:** The reviews found the risky paths untested.
- **Rules out:** Tests that need live services.

### D18: Clean-up in Release 2

- **Decision:** Release 2 deletes `backend/` and `database/` with their committed packages, the committed root `node_modules` (1,063 files), and the root `package.json`, lockfile and `scripts/start-all.js`, which start the frontend, its style build and the backend together. `npm run dev` in `frontend/` then keeps the styles current by itself. Release 2 also removes unused frontend packages and unused names from `.env.example`. One shared genre list serves the site and the daily job. `README.md`, `docs/` and `AGENTS.md` are rewritten to match, including the hosting facts and the rules about Supabase and the backend.
- **Rationale:** Nothing uses these once the backend goes, and stale instructions would mislead the next person or agent.
- **Rules out:** Leaving clean-up for a later release, and rewriting git history to shrink the repository.

## Exact text

| Where it appears | Text |
| --- | --- |
| Under the genre control | `Melon chart, December 28, 2026` |
| Late chart | `The latest chart is delayed. Showing December 26, 2026.` |
| Chart cannot load | `The chart could not load. Check your connection and try again.` Button: `Try again` |
| Playlists page | `Saved in this browser only. Clearing browser data deletes them.` |
| Backup buttons | `Download my playlists`, `Load playlists` |
| After loading a file | `Added 3 playlists. Skipped 1 you already have.` |
| Damaged or foreign file | `This file is not a Watermelon Music backup. Nothing was changed.` |
| Storage full or blocked | `Could not save. This browser's storage is full or turned off. Your existing playlists are unchanged.` |
| Song saved | `Saved to Morning commute` |
| Song removed | `Removed Neon Tide` Button: `Undo` |
| No playlists | `No playlists yet. Save a song from the charts to start one.` |
| Empty playlist | `This playlist is empty. Add songs from the charts.` |
| Delete playlist | `Delete "Morning commute" and its 6 songs? This cannot be undone.` Buttons: `Delete playlist`, `Cancel` |
| Spotify button | `Export to Spotify` |
| Playlist menu | `Open on YouTube`, `Copy song list`, `Download song list`, `Rename`, `Delete playlist` |
| Export finished | `Added 22 of 25 songs to Spotify. Not found:` then the songs. Link: `Open in Spotify` |
| Spotify sign-in cancelled | `Spotify was not connected. Nothing was exported.` Button: `Try again` |
| Spotify sign-in expired | `Your Spotify sign-in has expired. Connect again to continue.` Button: `Connect Spotify` |
| Export refused by Spotify | `Spotify only allows people the site owner has added. You can copy or download the song list instead.` |
| Export failed part way | `Spotify stopped after 100 of 140 songs.` Button: `Try the rest` |
| Lyrics links | `Korean lyrics (Melon)`, `English lyrics (search)` |

## Who receives what

| Who receives it | What | When | If it fails |
| --- | --- | --- | --- |
| The user, by GitHub email | GitHub's own notice that a run failed | A daily run fails | The chart date and late notice still show it on the site |

The site and job send no other messages.

## Your setup steps

Each is needed once, and the build will give exact instructions.

1. **Before Release 1:** add the YouTube key to GitHub's secrets, and turn on GitHub Pages.
2. **Before Release 2:** add the site's return address in Spotify's dashboard, and add up to 5 people.
3. **After Release 2 is checked:** turn off the Render service and remove settings nobody uses.

## Codebase and test facts

- All 15 Melon pages answered plain requests from the user's PC on 2026-12-28 with 100 complete rows each, 1,298 different songs in total. GitHub's servers are untested.
- The chart fields and page selectors are in `backend/src/services/scraper.js`.
- The same 15-genre list is in `frontend/src/views/ChartView.vue` and `backend/src/services/scraperService.js`.
- Playlist screens call the functions in `frontend/src/api/playlistStore.ts` through `frontend/src/composables/usePlaylist.ts`.
- The YouTube button already stops at 50 songs: `frontend/src/components/PlaylistControls.vue`.
- The app keeps no chart history today: `database/schema.sql`, `song_rankings`.
- `frontend/vercel.json` sends every address to the app, so playlist addresses work on reload.
- Pushing `main` deploys the live site, and Vercel must be told to ignore `chart-data`.

## Terminology

- **Daily job:** the scheduled GitHub run that makes the chart files. Not "scraper" or "cron".
- **Chart file:** one published file per genre.
- **Song number:** Melon's own number for a song, the only song identity in the new version.
- **Backup file:** the file made by "Download my playlists". Not "export", which means Spotify.
- **Song list:** a playlist as text or CSV for use elsewhere.

## Out of scope

- Deleting Supabase data or the Supabase project, which needs separate approval.
- Share links, sync between devices, and offline use.
- A chart history feature.
- Showing lyrics in the app.
- Spotify's Business tier.
- PrimeVue 5 and other major package upgrades.

## Accepted risks

- **Melon:** it may block the job or change its pages. The last good charts then stay, with their date.
- **Spotify:** it may change what its developer access allows. Only export would be affected.
- **Apple titles:** some titles will be missing or wrong. A romanized title fills a gap, and the corrections file fixes a wrong one.
- **GitHub schedule:** runs can start late, and GitHub turns schedules off after 60 days without repository activity. Daily commits to `chart-data` probably count, but GitHub does not say so.
- **Browser storage:** clearing browser data deletes playlists, and Safari can do so after 7 days of use without a visit. The backup file is the only protection.
- **Preview built outside the real components:** every affected component is being rewritten, so the pictures settle layout, not exact spacing.

## Gate overrides

- None
