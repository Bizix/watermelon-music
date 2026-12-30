import { isObject } from "./files.js";

const SEARCHES_PER_DAY = 90;
const IDS_PER_CHECK = 50;
const MAX_REFUSALS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 30;
// Checked a little early, so a few missed runs still leave every link checked within 30 days.
const RECHECK_DAYS = 25;

const pacificDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });

export function emptyLinks() {
  return { searches: { day: "", count: 0 }, songs: {} };
}

/** Whether a stored file can be used. Without a real count, the daily limit would not hold. */
export function isLinks({ searches, songs }) {
  const hasCount = typeof searches?.day === "string" && Number.isInteger(searches.count) && searches.count >= 0;
  return hasCount && isObject(songs);
}

/**
 * Brings the stored YouTube links up to date and changes `state` in place.
 *
 * `charts` are the charts accepted in this run, in genre order. `inUse` holds song numbers from every
 * current chart, new or kept. `save` stores the state.
 * Returns the problems found, each with a message and whether it fails the run.
 */
export async function updateLinks({ state, charts, inUse, titles = {}, corrections = {}, youtube, now, outOfTime, save }) {
  const problems = [];

  try {
    // Forget automatic answers so removing a correction allows a fresh search.
    for (const number of Object.keys(corrections)) delete state.songs[number];
    await recheck({ state, inUse, youtube, now, outOfTime });
    if (titles) problems.push(...(await search({ state, charts, titles, corrections, youtube, now, outOfTime, save })));
  } catch (error) {
    if (!error.kind) throw error;
    problems.push({ message: error.message, fails: error.kind === "key" });
  } finally {
    dropUnused({ state, inUse, now });
    await save();
  }

  return problems;
}

async function recheck({ state, inUse, youtube, now, outOfTime }) {
  const due = Object.entries(state.songs).filter(
    ([songNumber, entry]) => entry.checkedAt && inUse.has(songNumber) && age(entry.checkedAt, now) >= RECHECK_DAYS,
  );

  for (let start = 0; start < due.length; start += IDS_PER_CHECK) {
    if (outOfTime()) break;
    const group = due.slice(start, start + IDS_PER_CHECK);
    const existing = await youtube.findExisting([...new Set(group.map(([, entry]) => entry.youtubeId))]);

    for (const [songNumber, entry] of group) {
      if (existing.has(entry.youtubeId)) entry.checkedAt = now().toISOString();
      else delete state.songs[songNumber];
    }
  }
}

function dropUnused({ state, inUse, now }) {
  for (const [songNumber, entry] of Object.entries(state.songs)) {
    const last = entry.checkedAt ?? entry.searchedAt;
    if (!inUse.has(songNumber) && age(last, now) >= KEEP_DAYS) delete state.songs[songNumber];
  }
}

async function search({ state, charts, titles, corrections, youtube, now, outOfTime, save }) {
  const problems = [];
  let refusals = 0;
  const attempted = new Set();

  for (const song of charts.flatMap((chart) => chart.songs)) {
    if (attempted.has(song.songNumber) || Object.hasOwn(corrections, song.songNumber)) continue;
    const entry = state.songs[song.songNumber];
    if (entry?.youtubeId) continue;
    if (entry?.searchedAt && age(entry.searchedAt, now) < KEEP_DAYS) continue;

    const day = pacificDay.format(now());
    if (state.searches.day !== day) state.searches = { day, count: 0 };
    if (state.searches.count >= SEARCHES_PER_DAY || outOfTime()) break;

    // Counted and saved first, so a stopped run cannot lose it.
    attempted.add(song.songNumber);
    state.searches.count += 1;
    await save();

    let youtubeId;
    try {
      youtubeId = await youtube.findVideo(song, titles[song.songNumber]?.apple);
      refusals = 0;
    } catch (error) {
      if (error.kind !== "question") throw error;
      // One refused search is skipped and tried again next time. Several in a row are not about the song.
      problems.push({ message: `${error.message} for song ${song.songNumber}`, fails: false });
      refusals += 1;
      if (refusals === MAX_REFUSALS) break;
      continue;
    }

    const time = now().toISOString();
    state.songs[song.songNumber] = youtubeId ? { youtubeId, checkedAt: time, searchedAt: time } : { searchedAt: time };
  }

  return problems;
}

function age(time, now) {
  return (now().getTime() - new Date(time).getTime()) / DAY_MS;
}
