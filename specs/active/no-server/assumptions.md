# Assumptions: no-server

### A1: Japanese and Chinese-character titles are not romanized

- **Stage:** spec.md round 0 (authoring)
- **Would have asked:** Should Japanese titles without an official English title get a romanized line?
- **Decided:** No. Only Hangul is romanized. Such a title gets a second line only when Apple supplies one.
- **Rationale:** 15 of 1,298 songs are affected, and Japanese needs a dictionary to romanize correctly. D10 speaks of Korean titles.
- **Scope:** reduced
- **Reversible by:** adding entries to the corrections file, or adding a Japanese romanizer later.
- **Confirmed 2026-12-28:** RELAYED BY COORDINATOR, quoting the user: "4. Yes". The question was whether it is fine that about 15 Japanese or Chinese titles get no second line when Apple has no English title.

### A2: How an artist match is decided

- **Stage:** spec.md round 0 (authoring)
- **Would have asked:** What counts as "the artist also matches" in D10?
- **Decided:** The Latin name in Melon's own artist text, the app's existing artist name list, or an equal sound pattern after romanizing. Results marked as another version are skipped.
- **Rationale:** Apple does not return Korean names, so the Korean title cannot be compared. Eight test searches showed names spelled differently from strict romanization.
- **Scope:** unchanged
- **Reversible by:** changing the match rule or adding corrections.

### A3: Extra wording not in the confirmed text table

- **Stage:** spec.md round 0 (authoring)
- **Would have asked:** Are these added labels and messages fine?
- **Decided:** The strings in spec.md "Added text" are used as written.
- **Rationale:** The confirmed table covers the main messages, but some reachable states had none.
- **Scope:** unchanged
- **Reversible by:** editing the strings before or after the build.
- **Confirmed 2026-12-28:** RELAYED BY COORDINATOR, quoting the user: "4. Yes". The question was whether the short added messages are fine. The `Please check` row was added afterwards (A6).

### A4: PrimeVue leaves with the old components

- **Stage:** spec.md round 0 (authoring)
- **Would have asked:** May the unused PrimeVue packages be removed?
- **Decided:** Yes. The rewritten screens use the app's own colours and Font Awesome icons, so PrimeVue, its themes and PrimeIcons have no users.
- **Rationale:** D18 removes unused frontend packages. The code uses PrimeVue only for colour variables, not for components.
- **Scope:** unchanged
- **Reversible by:** adding the packages back.

### A5: Saved songs pick up newer YouTube links

- **Stage:** spec.md round 0 (authoring)
- **Would have asked:** Should a song saved before its video was found stay without one?
- **Decided:** When a chart loads, saved copies of its songs take the chart's video link.
- **Rationale:** It keeps saved links useful and fresh while D8's stored copies still work alone.
- **Scope:** unchanged
- **Reversible by:** removing the refresh step.

### A6: Spotify matches need a matching title and artist, or are listed for checking

- **Stage:** spec.md round 0 (authoring)
- **Would have asked:** Should export accept Spotify's first result whatever it is?
- **Decided:** No. It is a full match only if both title and artist match. If only one matches, the song is still added and is listed under `Please check` with the Spotify song that was added. If neither matches, it is listed as not found. A full match in either search comes before a half match.
- **Rationale:** A song reported as missing is better than a wrong song added silently.
- **Scope:** unchanged
- **Reversible by:** changing the match rule or removing the list.
- **Amended and confirmed 2026-12-28:** RELAYED BY COORDINATOR, quoting the user: "3. Yes". The question was whether songs where only the title or only the artist matches should be listed under "Please check". Before, a half match was added without a word.
- **Wording confirmed 2026-12-28:** RELAYED BY COORDINATOR, quoting the user: "2. yes". The question was whether `Added from Spotify:` is fine as the label for the song an export added.

### A7: Test seams

- **Stage:** spec.md round 0 (authoring)
- **Would have asked:** Do these test boundaries look right?
- **Decided:** The job is tested through its run function with fake web answers and a temporary folder. The site is tested through its storage and export modules and through rendered screens.
- **Rationale:** These are the highest boundaries that reach the risky behavior without live services.
- **Scope:** unchanged
- **Reversible by:** moving tests to another boundary.

### A8: Playlist search and adding to another playlist stay

- **Stage:** spec.md round 1
- **Would have asked:** Keep the two features the new pictures do not show?
- **Decided:** Yes. Search appears once there are 8 playlists, and `Add to another playlist` sits in each saved song's menu.
- **Rationale:** Both exist today, and no decision removes them.
- **Scope:** unchanged
- **Reversible by:** dropping either item.

### A9: HTML reader packages

- **Stage:** tasks.md row 2 (building)
- **Would have asked:** Should the job use `cheerio` although its newest version needs packages with known security faults?
- **Decided:** No. The job uses `htmlparser2`, `css-select` and `domutils` directly, in versions without known faults.
- **Rationale:** On 2026-12-28 `npm audit` reported 9 packages with faults for `cheerio` 1.2.0 and none for the replacement. The page reading rules are the same.
- **Scope:** unchanged
- **Reversible by:** returning to `cheerio` in `jobs/src/melon.js` once it is fixed.

### A10: Korean notes in brackets after a Latin title

- **Stage:** tasks.md row 4 (building)
- **Would have asked:** Should `White Christmas (화이트 크리스마스)` get a second line?
- **Decided:** No. A title that is Latin outside its brackets gets none, and only the text outside brackets is romanized.
- **Rationale:** D10 gives no second line to titles that already read in Latin letters. AC12's words could be read the other way, which would show `White Christmas (hwaiteu keuriseumaseu)`.
- **Scope:** unchanged
- **Reversible by:** the title rule in `jobs/src/titles.js`.
- **Confirmed 2026-12-28:** RELAYED BY COORDINATOR, quoting the user: "3. yes". The question was whether a title like `White Christmas (화이트 크리스마스)` should stay without a second line.
