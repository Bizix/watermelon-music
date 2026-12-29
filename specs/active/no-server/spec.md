---
status: implementing
created: 2026-12-28
author: "Claude, for the project owner"
---

# Watermelon Music without a server

## Goal

Replace the Supabase project and the Node backend with chart files made once a day, so the site opens at once and has no server, database or login to maintain.
Playlists move into the visitor's browser.
The approved UI and functionality improvements ship in the same new version.

Release 1 adds the daily job and leaves the site unchanged.
Release 2 replaces the site and removes the old code.

## User Stories

- As a visitor, I want charts to open at once and show their date, so that I can trust what I see.
- As a visitor who does not read Korean, I want an English or romanized title, so that I can recognise songs.
- As a visitor, I want to save songs without an account, so that I can keep playlists.
- As a visitor, I want a backup file, so that clearing my browser does not lose my playlists.
- As a visitor Spotify does not allow, I want a song list or YouTube, so that I can still take a playlist out.
- As one of the people the owner added in Spotify, I want one-click export that tells me what was missing, so that I can finish the playlist.
- As a keyboard, screen-reader or phone user, I want every action to be reachable, so that I can use the whole site.
- As the owner, I want failed runs to keep the last good chart and to tell me, so that the site never goes blank.

## Acceptance Criteria

### Daily job (Release 1)

- [ ] AC1: One run fetches the 15 Melon day charts one after another without a browser and writes one chart file per genre. Each file holds the genre code, the Melon chart date, the time of the last successful fetch, and the songs in rank order.
- [ ] AC2: Each song in a chart file has rank, movement (same, new, up or down with a number), song number, title, second title line or none, artist, album or none, art address or none, and YouTube video ID or none. Without an album the site leaves it out, and without art it shows a plain square. The same holds for saved songs.
- [ ] AC3: A chart is refused if it has fewer than 90 songs, a repeated rank, a row without a readable rank, a song without a title, artist or song number, no readable date, or a date older than the file already kept. Charts that pass these checks but have the same song list as another in the same run are all refused. A refused or unreachable chart keeps its previous file unchanged. A gap in the ranks is accepted.
- [ ] AC4: When some charts fail, the others still publish, and the run is marked failed afterwards, naming the genre codes that failed. A run is also marked failed if publishing fails, or if a chart is still not current after the second scheduled try.
- [ ] AC5: The job is scheduled for 05:17 UTC (10:17 PM Vancouver) and 11:17 UTC (4:17 AM Vancouver), and can be started by hand.
  Before 14:00 in Seoul, a published chart dated two days ago or later is current.
  From 14:00 onward, a published chart dated yesterday or later is current.
  If publishing fails, the workflow waits 30 seconds and retries once.
  If both attempts fail, the run fails and the next scheduled run checks the last successfully published charts again.
  A scheduled run fetches only the charts that are not current, and does nothing if all 15 are.
  A manual run always fetches all 15.
  Melon's page showed the previous Seoul day at 1:25 PM Seoul time on 2026-12-29, and this is checked again on the first real runs.
- [ ] AC6: Two runs never write at the same time.
- [ ] AC7: Results are kept on the `chart-data` branch and published to GitHub Pages by the same run. The job never commits to `main`, and pushes to `chart-data` start no Vercel deployment.
- [ ] AC8: The job uses stored YouTube links by song number and searches only for songs without one, Top 100 first and then the other genres in list order. It makes at most 90 searches per YouTube quota day (midnight to midnight Pacific), counted across runs. A song whose search found nothing is tried again after 30 days.
- [ ] AC9: Every stored link in use is rechecked at least every 30 days. A dead one is removed and searched for again. If YouTube finds none of 10 or more videos it was asked about together, it counts as unavailable and the links stay. A link not in any chart is deleted once its last check is 30 days old.
- [ ] AC10: If YouTube is unavailable, refuses the key or is over its limit, charts still publish with the links already known. A refused key marks the run failed. Reaching the daily limit does not.
- [ ] AC11: The job finds every YouTube link itself. It reads no link file and never contacts Supabase.
- [ ] AC12: Credits and version notes (feat., with, prod., inst., remix, ver., OST, part numbers) are ignored when judging a title. If what remains is Latin, or has a Latin title in brackets, there is no second line. Any other title gets one: first a manual correction, then Apple's US title when the artist matches, then a romanized title if it contains Hangul, otherwise none. Results are stored by song number, and Apple is asked at most 20 times a minute. A song without an Apple match is asked about again after 30 days.
- [ ] AC13: If Apple is unavailable, charts still publish, and affected songs show the romanized title until a later run succeeds.
- [ ] AC14: A manual run can be told to treat one chosen genre as failed. That chart keeps its previous file, the others publish, and the run ends as failed.
- [ ] AC15: No log line, chart file or commit contains the YouTube key.
- [ ] AC16: Before Release 2 lands, a scheduled run on each of 3 days in a row (first or second try) has ended successfully with all 15 charts current and published. One separate manual run with a forced failure has kept the old file, and does not break the streak. If Melon refuses GitHub's servers, work stops and the owner decides where to run the job.

### Charts (Release 2)

- [ ] AC17: Choosing a genre shows its songs from the published file, with the text `Melon chart, <date>`. No request goes to the old backend or to Supabase.
- [ ] AC18: If the file's last successful fetch is more than 48 hours old, the late notice shows with the chart's date.
- [ ] AC19: If a file is missing, unreadable, or not received within 15 seconds, the failure text and `Try again` show, and pressing it loads again. The page is never blank.
- [ ] AC20: Switching genre quickly always ends on the genre chosen last.
- [ ] AC21: The genre control and chart date stay visible while scrolling, and the chosen genre is announced as selected.
- [ ] AC22: At 1280 px a chart row is at most 68 px tall and shows YouTube, Spotify, a lyrics menu and a labelled `Save` or `Saved` button. At 375 px it is at most 76 px, the art opens YouTube, and pressing the row's text shows or hides YouTube, Spotify and lyrics. The phone layout applies below 768 px and the desktop layout from 768 px up, on every screen. There is no sideways scroll at any width from 375 px. `Saved` means the song is in at least one playlist.
- [ ] AC23: On phones Save is a 44 px `+` or tick with no visible word, named `Save <title>` or `Saved: <title>` for screen readers.
- [ ] AC24: A song without a video opens a YouTube search for its title and artist. The Spotify link always opens a Spotify search for them.
- [ ] AC25: Both lyrics links appear on charts and in playlists. They reuse the address building of `buildLyricsLinks` from the `feat/lyrics-links` branch, adapted to the new song number field, with the visible labels in `decisions.md` at both widths.

### Playlists (Release 2)

- [ ] AC26: Anyone can create, open, rename, reorder and delete playlists and add or remove songs without signing in. Everything is still there after a reload. With 8 or more playlists, a search field filters them by name.
- [ ] AC27: Save opens a menu listing each playlist and whether it holds the song. Choosing one adds or removes the song. A new playlist can be made there and receives the song. The menu is always fully inside the screen, including on the last song.
- [ ] AC28: Each entry keeps its own title, second line, artist, album, art, song number and video ID, so a song that has left the chart still shows in full. When a loaded chart has a video ID for a saved song, the saved copy takes it.
- [ ] AC29: A song is never in one playlist twice. A blank name is refused. A name already used gets a number when creating, loading or renaming, such as `Mix (1)`. Renaming ignores the playlist's own current name.
- [ ] AC30: `/playlists/<id>` opens that playlist, survives a reload, and Back returns to where the visitor was. An unknown ID shows a message and a way back to all playlists.
- [ ] AC31: At 1280 px the list of playlists sits beside the open one. At 375 px they are separate screens. An open playlist shows its name and song count, and every song shows its artist.
- [ ] AC32: Removing a song happens at once and offers Undo for 8 seconds. Undo puts it back in its old place, or at the end if the list is now shorter, and never twice. If the playlist no longer exists, Undo does nothing.
- [ ] AC33: Deleting a playlist asks first in a dialog in the middle of the visible screen. Deleting the open playlist returns to `/playlists`.
- [ ] AC34: Dragging a song, or using Move up and Move down in its menu, saves the order at once. At 1280 px these sit in the row's menu with the lyrics links and `Add to another playlist`, which opens the Save menu. At 375 px, pressing a playlist row's text shows all of them together with YouTube and Spotify. The first song has no Move up and the last no Move down.
- [ ] AC35: A change made in one tab appears in another open tab without a reload, and neither tab overwrites the other's change.
- [ ] AC36: If saving fails because storage is full or blocked, the storage message shows and the stored playlists are unchanged.
- [ ] AC37: If stored playlists cannot be read, they are left untouched, a message says so, and the visitor can download the raw data or, after confirming, start again. Until then, every action that would write playlists is refused with that same message.

### Backup and ways out (Release 2)

- [ ] AC38: `Download my playlists` saves one JSON file holding all playlists in full. Loading it in an empty browser restores the same names, songs and order.
- [ ] AC39: Loading adds playlists and never changes existing ones. A playlist with the same name and the same songs in the same order, or a numbered copy of that name with them, is skipped, and the message counts added and skipped.
- [ ] AC40: A file that is damaged, foreign, over 20 MB or has any invalid entry changes nothing and shows the file message. The limit is above the largest backup that browser storage can produce.
- [ ] AC41: `Copy song list` copies one `Artist - Title` line per song. `Download song list` saves a CSV in UTF-8 with a byte order mark and a header row of title, artist and album. Every field is quoted, and a value starting with `=`, `+`, `-` or `@` is written so that a spreadsheet treats it as text. Korean text shows correctly when the file is opened in Excel.
- [ ] AC42: `Open on YouTube` opens the first 50 songs that have a video, and is disabled when none has one.
- [ ] AC43: An empty playlist shows its message, and its export, copy and download actions are disabled.

### Spotify export (Release 2)

- [ ] AC44: `Export to Spotify` is on every open playlist. If not connected, it signs in to Spotify first, returns to the same playlist and continues.
- [ ] AC45: Sign-in uses Authorization Code with PKCE and a random state value, asks only for `playlist-modify-private`, and uses no secret. A return with a wrong or missing state is refused. The access token is kept for the browser session only, and no refresh token is kept.
- [ ] AC46: Export matches songs first, then creates one private playlist through `POST /me/playlists`, then adds songs in order in groups of at most 100 through `POST /playlists/{id}/items`. Pressing export twice while it runs creates one playlist. A song counts as a full match only if both its title and its artist match. If only one of them matches, the song is still added and is listed for checking (AC47). If neither matches, it is not found. A full match anywhere in the results of both searches is used before any half match.
- [ ] AC47: While it runs, progress shows. The result says how many songs were added, lists those not found, and links to the playlist. Half matches count as added and are listed under `Please check`, each with the song from the site and the Spotify song that was added. The heading is left out when there are none. If no song has a full or half match, no playlist is created and a message says so.
- [ ] AC48: If adding fails part way, the message says how many were added, and `Try the rest` continues in the same Spotify playlist after the last confirmed group, and never sends a confirmed group again. The list of matched songs is fixed when the export starts, so later edits do not change a retry. The songs not found and the songs to check are kept with the progress, so the result after a retry lists all of them, including those added before the failure. Progress is saved as soon as the Spotify playlist is created, even with 0 songs added, and is kept for the browser session, so it survives the trip to Spotify. Each site playlist has its own progress. While it exists, `Export to Spotify` on that playlist continues it too. Exporting another playlist does not touch it. It is cleared when the export completes, so a later export creates a new Spotify playlist. If Spotify says the stored playlist is missing or belongs to another account, progress is cleared and the general export failure text shows. Its `Try again` starts a new export.
- [ ] AC49: Cancelled sign-in, expired sign-in and a refusal by Spotify (403, except AC48's other account case) each show their own message from `decisions.md`. The refusal message offers the song list. A wrong or missing state shows the cancelled message. A rate limit of up to 30 seconds is waited out. A longer one, a network failure or a Spotify error before any song is added shows the general export failure text with `Try again`, which continues in the Spotify playlist if one was already created.

### Look, messages and clean-up (Release 2)

- [ ] AC50: Charts and Playlists are always visible in the header. There is no login, account or settings screen.
- [ ] AC51: The dark theme covers every screen, menu, dialog and message. It follows the device setting until the visitor uses the switch, and then keeps that choice.
- [ ] AC52: Text contrast is at least 4.5:1, and icons and control outlines at least 3:1, in both themes. The main green in light is rgb(0, 120, 2).
- [ ] AC53: Every control is at least 44 px in both directions on phones, has an accessible name, works by keyboard and shows focus. Dialogs take focus, keep it, close with Escape and return it. Messages are announced.
- [ ] AC54: Every message uses the wording in `decisions.md` "Exact text" or "Added text" below, including the `Please check` list.
- [ ] AC55: `backend/`, `database/`, root `node_modules/`, root `package.json`, root `package-lock.json`, `scripts/start-all.js` and all unused frontend files and packages are gone. No Supabase, backend or lyrics-server setting name remains in the code or `.env.example`.
- [ ] AC56: The site and the job read the same genre list file.
- [ ] AC57: `npm run dev` in `frontend/` shows style changes without another command, and `npm run build` works from a clean install.
- [ ] AC58: `README.md`, `docs/` and `AGENTS.md` describe the new version, its commands, its hosting and its chart files, with no instruction that depends on Supabase or the backend. The template text in `frontend/README.md` is gone.
- [ ] AC59: Automated tests cover D17's list and pass without contacting any live service.

### Added text

These strings are not in the confirmed table. The user confirmed them later (assumption A3), and asked for the `Please check` list (assumption A6).

| Where it appears | Text |
| --- | --- |
| Chart loading | `Loading chart...` |
| New playlist | Button: `New playlist`. Field: `Playlist name`. Button: `Create` |
| Name field when there are no playlists yet | Starts with `My playlist` |
| Playlists page with none open, desktop | `Choose a playlist.` |
| Unknown playlist address | `This playlist is not saved in this browser.` Link: `All playlists` |
| Unreadable saved playlists | `Your saved playlists could not be read. Nothing was deleted.` Buttons: `Download the damaged data`, `Start again` |
| Confirming Start again | `Start again and delete the damaged data? This cannot be undone.` Buttons: `Start again`, `Cancel` |
| Song menu in a playlist | `Move up`, `Move down`, `Add to another playlist` |
| Search field with 8 or more playlists | `Search playlists` |
| Search finds nothing | `No playlists match.` |
| Blank playlist name | `Enter a name for the playlist.` |
| Export with nothing missing | `Added 25 of 25 songs to Spotify.` Link: `Open in Spotify` |
| Export with half matches, after the result and any `Not found` list | `Please check:` then two lines for each song: `Neon Tide - Mina Vale` and `Added from Spotify: Neon Tide (Live) - Mina Vale` |
| Export running | `Exporting 12 of 25...` |
| Nothing found on Spotify | `None of these songs were found on Spotify. Nothing was exported.` |
| Export failed before any song was added, or the saved Spotify playlist can no longer be used | `The export to Spotify did not work. Try again, or copy the song list instead.` Button: `Try again` |
| Song list copied | `Song list copied` |
| Copy blocked by the browser | `Could not copy. Download the song list instead.` |

Counts use the singular for one, such as `1 song`. The `Skipped`, `Not found` and `Please check` parts are left out when they are zero.

## Testing Decisions

Tests check what a caller or visitor can observe.

- **Job:** run the whole job function with fake web answers, a fixed clock and a temporary data folder, then read the files and the result. The current app has no test for this area. Samples are small invented Melon pages with the same structure as the real one.
- **Titles:** test the title function with a table of input and expected second line. It includes `Neon Tide` (none), `GLASS HEART (feat. 하늘)` (none), `봄날의 약속 (Promise of Spring)` (none), `봄날의 약속` (one), `봄날의 약속 (Inst.)` (one) and `봄날의 약속 Part.2` (one).
- **Playlists and backup:** test the storage module against a fake `localStorage` that can also fail. It replaces `frontend/src/api/playlistStore.test.ts`.
- **Spotify:** test the export module with a fake `fetch`, covering 101 songs, 403, 401, 429, partial failure, state mismatch, and full, title-only, artist-only and missing matches.
- **Screens:** render the chart, playlist and callback screens and check loading, failure, empty and late states and accessible names.
- **Browser check:** run `/click-through` covering every screen and state at 375 px and 1280 px in both themes. There is no login, so the signed-in pass from `AGENTS.md` becomes a connected-to-Spotify pass.

## UI Reference

- Source: version D of the design round, in `ui/chart-desktop-light.png`, `ui/chart-desktop-dark.png`, `ui/chart-phone-light.png`, `ui/chart-phone-dark.png`, `ui/playlist-desktop-light.png` and `ui/playlist-phone-light.png`. The user picked it from working versions with invented songs. The pictures were made on a standalone page, because every affected component is being rewritten.
- Binding: header with Charts and Playlists, row content and order, phone expansion under the row, playlist list beside the open playlist, menu contents, main green, dark theme style.
- Illustrative: song data, art, exact spacing and icon shapes. The shorter lyrics labels in the phone picture are illustrative too. The phone playlist picture does not show the expansion described in AC34. The pictures show no loading, failure, late, dialog or message states, which follow the same style.

## Constraints

- Node 24, matching the `engines` pin from `chore/frontend-deps`.
- `chore/frontend-deps` and `feat/lyrics-links` land before Release 2 work starts.
- Melon is asked for one page at a time with a pause between requests and an honest client name that gives no personal or project details.
- GitHub may start a schedule late, and turns schedules off after 60 days without repository activity.
- Chart files are public and are read from another web address, so the site must treat them as untrusted input.
- The Spotify return address must match exactly, so export does not work on Vercel preview addresses.
- Spotify search returns at most 10 results per request.

## Out of Scope

- Deleting Supabase data or the Supabase project.
- Accounts, sync between devices, share links and offline use.
- A chart history feature.
- Lyrics inside the app.
- Spotify's Business tier.
- Major package upgrades and rewriting git history.
- Romanizing Japanese or Chinese characters (assumption A1).

## Security and privacy

- The site keeps no personal data on any server. Playlists stay in the visitor's browser and leave it only through an action the visitor takes.
- There are no accounts or roles, so there is no access control or audit record to design. Spotify itself decides who may export.
- The YouTube key is the only secret. It lives in GitHub's secrets, is sent as a request header rather than in an address, and never reaches the site, logs or files.
- The Spotify client ID is public by design. The access token stays in session storage and is sent only to Spotify.
- Chart files and loaded backup files are checked field by field. Links are built from checked numbers and IDs, art must come from `https://cdnimg.melon.co.kr/`, and text is never inserted as HTML.
- Tests and samples use invented songs and playlists only.
