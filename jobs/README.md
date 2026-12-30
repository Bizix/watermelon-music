# Daily chart job

Fetches the 15 Melon day charts, adds YouTube links and second titles, and publishes one file per genre.
It runs on GitHub through `.github/workflows/daily-charts.yml`.
The site does not use these files yet.

## When it runs

| Start | Vancouver | What it does |
| --- | --- | --- |
| 05:17 UTC | 10:17 PM | Fetches missing or outdated charts |
| 11:17 UTC | 4:17 AM | Tries the charts that are still old, and fails if any stays old |
| By hand | any time | Fetches all 15 charts |

GitHub can start a scheduled run hours late, even after midnight in Seoul.
Passing midnight in Seoul does not change the date the job expects.
A chart Melon publishes before 14:00 may wait until the next scheduled run.
Before 14:00, the job expects the chart from two days ago.
From 14:00 onward, it expects yesterday's chart.
A newer chart also counts as current.

It turns schedules off after 60 days without activity in the repository.
GitHub keeps only one waiting run, so starting a third run cancels the one that waits.
If the runs stop, open "Daily charts" on the Actions page and turn it on again.

The first run looks up about 800 titles and can take over 45 minutes.
Later runs take a few minutes.
YouTube links fill in over about 15 days, Top 100 first, because the job makes at most 90 searches a day.

## Where the results are

- Published: `<GitHub Pages address>/charts/<genre code>.json`.
- Stored on the `chart-data` branch: `charts/`, and `state/` with the known links and titles.

Do not edit the `chart-data` branch by hand, except to repair a damaged file as described below.

## Commands

Run these in the root folder.
They need Node 24.

```
npm --prefix jobs ci
npm --prefix jobs test
npm --prefix jobs start
```

The tests use invented songs and call no website.
`start` calls Melon, YouTube and Apple, and writes to `jobs/data/` unless `CHART_DATA_FOLDER` names another folder.
Without a YouTube key it still writes the charts, but ends as failed.

| Setting | Meaning |
| --- | --- |
| `YOUTUBE_API_KEY` | The YouTube key. Never write it in a file of this repository |
| `CHART_DATA_FOLDER` | Where the charts and stored results are |
| `CHART_MODE` | `scheduled` fetches only old charts. Anything else fetches all |
| `LAST_TRY` | `true` fails the run if a chart is still old |
| `FAIL_GENRE` | A genre code to treat as failed |

## Correct a YouTube link

A YouTube search can pick the wrong video.
Unless the song itself names the version, the job skips reactions, covers, karaoke, instrumentals (Inst. or MR), fancams, fan recordings, behind-the-scenes clips, teasers, trailers, previews, dance practices, nightcore, sped-up or slowed tracks, loops and hour-long versions.
It also accepts covers on the artist's own channel.
A label alone in brackets does not count as another song title.
Lyric uploads rank below music videos even on Topic channels.

Every 25 days the job checks whether YouTube still lists the video ID.
It keeps the link if the ID is still there.

The owner can correct a match by adding the song number and the right video ID to `jobs/corrections/links.json`.
The owner’s choice always wins.
If the file is damaged, the run fails and all link work stops until the owner fixes it, even when every chart is current.

```json
{
    "12345678": "video000001"
}
```

The song number is `songNumber` in the chart file.
Copy the 11 characters after `watch?v=` in the YouTube address.
An empty text (`""`) leaves the song without a video ID in the chart file.
A coming feature on the site will open a YouTube search for songs without a video ID.
The job skips searches and checks for songs in this file.
Remove the entry to let the job search again.
The change shows after the next run that fetches a chart with that song.

## Correct a second title

Add the song number and the right title to `jobs/corrections/titles.json`:

```json
{
    "12345678": "Promise of Spring"
}
```

The song number is `songNumber` in the chart file.
An empty text (`""`) removes the second line.
A title that already reads in Latin letters never gets a second line.
The change shows after the next run that fetches a chart with that song.

## What a failed run means

GitHub sends the notice to one person.
For a scheduled run, that is whoever created the workflow, last changed its schedule or turned it on again.
For a run started by hand, it is whoever started it.
They get an email only if "Failure emails" below is set up.

Open the run on the Actions page: the reason is at the top, or in the log of the step that failed.

| Message | Meaning | What to do |
| --- | --- | --- |
| `Chart <code> failed: status <number>` or `no answer` | Melon refused or did not answer | Wait for the next run. If all charts fail every day, Melon is probably refusing GitHub |
| `Chart <code> failed:` and a reason about songs, ranks or the date | Melon's page was incomplete or has changed | Wait for the next run. If it stays, `jobs/src/melon.js` needs a change |
| `Chart <code> failed: same songs as another genre` | Melon answered several genres with one page, so none of them was used | Wait for the next run. If it stays, Melon has probably changed its addresses and the job needs a change |
| `Chart <code> failed: unexpected <name>` | An error the job does not know | If it stays, the job needs a change |
| `Chart <code> failed: still not current` | The chart was still older than expected after the second try | Check Melon's page if the problem lasts more than a day |
| `Chart <code> failed: asked to fail` | The test below | Nothing |
| `The genre to fail is not in the genre list` | The test below was started with a wrong code | Use a code from `frontend/src/data/genres.json` |
| `YouTube key: <reason>` | The key is missing, wrong or not allowed | Repeat "YouTube key" below |
| `The stored link corrections are damaged` | `jobs/corrections/links.json` has a mistake, such as a bad song number or video ID | Correct the file |
| `The stored title corrections are damaged` | `jobs/corrections/titles.json` has a mistake, such as a comma too many | Correct the file |
| `The stored links are damaged` or `The stored titles are damaged` | A file in `state/` on the `chart-data` branch is broken | See "Repair a stored file" below |
| `Links stopped` or `Titles stopped` | A stored file has a bad entry, or an error the job does not know | See "Repair a stored file" below. If that does not help, the job needs a change |
| Both attempts to publish the charts failed | GitHub Pages could not publish the charts | Wait for the next run or repeat "GitHub Pages" below if the problem persists |
| Another step failed | GitHub or a download had a problem | Wait for the next run. If it stays, the job or the repository settings need a change |

If publishing fails, the workflow waits 30 seconds and tries once more in case GitHub has not listed the upload yet.
It stores the charts only after a successful publish.

A failed chart keeps its last good version, and the other charts are still published.
A warning such as `YouTube limit` does not fail the run.

## Repair a stored file

`state/links.json` holds the links, and `state/titles.json` holds the titles.

- After `The stored links are damaged` or `Links stopped`, repair `links.json`.
- After `The stored titles are damaged` or `Titles stopped`, repair `titles.json`.

The job never replaces a file it calls damaged, so the newest version of that file is the broken one.
While the links file is damaged, new charts still show valid corrections from `jobs/corrections/links.json`.
Other songs have no video ID.
While the titles file is damaged, new charts carry no English titles from Apple.
While the titles file is damaged, the job skips new YouTube searches but still checks whether linked videos exist.
After `Links stopped` or `Titles stopped`, known links and titles still show, but several of the newest versions may be broken.

1. On GitHub, open the `chart-data` branch.
2. Open the folder `state`.
3. Open the file to repair.
4. Press "History".
5. Find the second version in the list.
6. Press its `<>` button, "View code at this point". Pressing the title of the version shows only its changes.
7. Press the "Copy raw file" button above the text.
8. Go back to the file on the `chart-data` branch.
9. Press the pencil to edit it.
10. Click inside the text.
11. Press Ctrl+A to select all of it (Cmd+A on a Mac).
12. Press Ctrl+V to paste over it (Cmd+V on a Mac).
13. Press "Commit changes".
14. Choose "Commit directly to the `chart-data` branch".
15. Press "Commit changes" again.
16. On the Actions page, open "Daily charts".
17. Press "Run workflow".
18. Leave the genre box empty and press the green "Run workflow" button.

If the run shows the same message, that version was broken too.
Repeat the steps with the version below the one you used.

## Test a failure on purpose

1. Open the repository on GitHub.
2. Open "Actions".
3. Open "Daily charts" in the list on the left.
4. Press "Run workflow".
5. Type one genre code in the box, for example `GN0200`.
6. Press the green "Run workflow" button.

The run must end as failed and name that genre.
Its file must stay the same, and the other 14 charts must be published.

## Set up once

These steps belong to the owner of the repository.
Do them before the workflow reaches `main`.

### GitHub Pages

1. Open the repository on GitHub.
2. Open "Settings".
3. Open "Pages" in the list on the left.
4. Under "Build and deployment", set "Source" to "GitHub Actions".

### Failure emails

1. On GitHub, press the inbox icon at the top right.
2. Open "Manage notifications" in the list on the left.
3. Press "Notification settings".
4. Under "System", find "Actions" and open its menu.
5. Choose "Email".
6. Choose "Only notify for failed workflows".
7. Press "Save".
8. Open the repository's page.
9. Look at the button at the top. If it says "Unwatch", you are done.
10. If it says "Watch", press it.
11. Choose "All Activity".

### YouTube key

Make a new key only for this job, and leave the old key as it is.

1. Open Google Cloud.
2. At the top, choose the project that has the old YouTube key.
3. Open "APIs & Services".
4. Open "Credentials".
5. Press "Create credentials".
6. Choose "API key".
7. Name it, for example, `Daily chart job`.
8. Under "API restrictions", allow only "YouTube Data API v3".
9. Under "Application restrictions", choose "None", because GitHub's addresses change.
10. Press "Create".
11. Copy the new key.
12. On GitHub, open the repository's "Settings".
13. Open "Secrets and variables".
14. Open "Actions".
15. Press "New repository secret".
16. Type `YOUTUBE_API_KEY` as the name.
17. Paste the new key as the secret.
18. Press "Add secret".

If `YOUTUBE_API_KEY` is already in the list, press the pencil beside it instead of "New repository secret", then paste the new key and save.

The old server keeps its own key.
Keys in the same Google project share the limit of 100 searches a day.

### Vercel

1. Open the project in Vercel.
2. Open "Settings".
3. Open "Build and Deployment".
4. Read "Root Directory". It should be `frontend`.
5. If it is anything else, change nothing and say so before the workflow reaches `main`.
