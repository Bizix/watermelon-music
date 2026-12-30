import path from "node:path";
import { fileURLToPath } from "node:url";

import genres from "../../frontend/src/data/genres.json" with { type: "json" };
import { isObject, readJson, writeJson } from "./files.js";
import { emptyLinks, isLinks, updateLinks } from "./links.js";
import { ChartError, fetchChartPage, readChart } from "./melon.js";
import { createApple, secondTitle, updateTitles } from "./titles.js";
import { createYouTube, isVideoId } from "./youtube.js";

const PAGE_PAUSE_MS = 3_000;
const TITLE_LIMIT_MS = 60 * 60 * 1000;
const LINK_LIMIT_MS = 70 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const CORRECTIONS_FILE = fileURLToPath(new URL("../corrections/titles.json", import.meta.url));
const LINK_CORRECTIONS_FILE = fileURLToPath(new URL("../corrections/links.json", import.meta.url));

function isLinkCorrections(entries) {
  return Object.entries(entries).every(
    ([number, id]) => /^[1-9]\d*$/.test(number) && (id === "" || isVideoId(id)),
  );
}

const seoulDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" });

/**
 * Fetches the charts that are due and writes them to `dataFolder`.
 *
 * `mode` is `manual` (all genres) or `scheduled` (only charts that are not current). `forcedGenre` is treated
 * as failed. With `lastTry`, a genre that is still not current counts as failed too.
 * Returns whether any chart changed, the genre codes that failed, and the other problems, each with a message
 * and whether it fails the run.
 */
export async function runJob({
  dataFolder,
  mode,
  forcedGenre = "",
  lastTry = false,
  key,
  fetch,
  now,
  wait,
  correctionsFile = CORRECTIONS_FILE,
  linkCorrectionsFile = LINK_CORRECTIONS_FILE,
}) {
  if (forcedGenre && !genres.some(({ code }) => code === forcedGenre)) {
    throw new Error("The genre to fail is not in the genre list");
  }

  const started = now().getTime();
  // Expect yesterday's chart from 14:00 in Seoul, when Melon has usually published it.
  const expectedDate = seoulDay.format(started - DAY_MS - 14 * 60 * 60 * 1000);
  const isCurrent = (chart) => chart?.chartDate >= expectedDate;
  const chartFile = (code) => path.join(dataFolder, "charts", `${code}.json`);
  const problems = [];

  const charts = new Map();
  for (const { code } of genres) {
    charts.set(code, await readKeptChart(chartFile(code), problems));
  }

  const due = genres.filter(({ code }) => mode === "manual" || !isCurrent(charts.get(code)));
  const { accepted, failures } = await fetchCharts({ due, charts, forcedGenre, fetch, now, wait });
  for (const chart of accepted) charts.set(chart.genre, chart);

  const overrides = await readStore(linkCorrectionsFile, {}, "link corrections", problems, isLinkCorrections);
  if (accepted.length) {
    const deadline = (limit) => () => now().getTime() - started >= limit;
    const inUse = new Set();
    for (const chart of charts.values()) {
      for (const song of chart?.songs ?? []) inUse.add(song.songNumber);
    }
    const shared = { accepted, inUse, dataFolder, problems, fetch, now };

    const { titles, corrections } = await fillTitles({
      ...shared, wait, correctionsFile, outOfTime: deadline(TITLE_LIMIT_MS),
    });

    const links = await fillLinks({
      ...shared, key, titles, corrections: overrides, outOfTime: deadline(LINK_LIMIT_MS),
    });

    for (const chart of accepted) {
      const songs = chart.songs.map((song) => {
        const second = secondTitle(song, { corrections, apple: titles?.[song.songNumber]?.apple });
        const youtubeId = overrides?.[song.songNumber] ?? links.songs[song.songNumber]?.youtubeId;
        return { ...song, ...(second && { secondTitle: second }), ...(youtubeId && { youtubeId }) };
      });
      await writeJson(chartFile(chart.genre), { ...chart, songs });
    }
  }

  if (lastTry) {
    for (const { code } of genres) {
      if (!failures.has(code) && !isCurrent(charts.get(code))) failures.set(code, "still not current");
    }
  }
  for (const [code, reason] of failures) problems.push({ message: `Chart ${code} failed: ${reason}`, fails: true });

  return { changed: accepted.length > 0, failedGenres: [...failures.keys()], problems };
}

async function readKeptChart(file, problems) {
  try {
    const chart = await readJson(file);
    const fits = Array.isArray(chart?.songs) && chart.songs.every((song) => song?.songNumber);
    if (chart !== null && !fits) throw new Error(`${path.basename(file)} is damaged`);
    return chart;
  } catch (error) {
    // The chart is fetched again, which repairs the file.
    problems.push({ message: `Kept chart: ${error.message}`, fails: false });
    return null;
  }
}

async function fetchCharts({ due, charts, forcedGenre, fetch, now, wait }) {
  const accepted = [];
  const failures = new Map();
  let asked = false;

  for (const { code } of due) {
    if (code === forcedGenre) {
      failures.set(code, "asked to fail");
      continue;
    }
    if (asked) await wait(PAGE_PAUSE_MS);
    asked = true;

    try {
      const page = await fetchChartPage(code, { fetch, wait });
      const time = now();
      const { chartDate, songs } = readChart(page, {
        today: seoulDay.format(time),
        previousDate: charts.get(code)?.chartDate,
      });
      accepted.push({ version: 1, genre: code, chartDate, fetchedAt: time.toISOString(), songs });
    } catch (error) {
      failures.set(code, error instanceof ChartError ? error.message : `unexpected ${error.name}`);
    }
  }

  // Melon answered with one page for several genres, and nothing tells which genre it belongs to.
  const songList = (chart) => chart.songs.map((song) => song.songNumber).join();
  const lists = accepted.map(songList);
  const isRepeated = (chart) => lists.filter((list) => list === songList(chart)).length > 1;
  for (const chart of accepted.filter(isRepeated)) failures.set(chart.genre, "same songs as another genre");

  return { accepted: accepted.filter((chart) => !failures.has(chart.genre)), failures };
}

async function fillLinks({ accepted, inUse, dataFolder, problems, fetch, now, outOfTime, key, titles, corrections }) {
  const file = path.join(dataFolder, "state", "links.json");
  const state = await readStore(file, emptyLinks(), "links", problems, isLinks);
  if (!state || !corrections) return state ?? emptyLinks();

  try {
    problems.push(
      ...(await updateLinks({
        state,
        charts: accepted,
        inUse,
        titles,
        corrections,
        youtube: createYouTube({ key, fetch }),
        now,
        outOfTime,
        save: () => writeJson(file, state),
      })),
    );
  } catch (error) {
    problems.push({ message: `Links stopped: unexpected ${error.name}`, fails: true });
  }
  return state;
}

async function fillTitles({ accepted, inUse, dataFolder, problems, fetch, now, outOfTime, wait, correctionsFile }) {
  const file = path.join(dataFolder, "state", "titles.json");
  const corrections = await readStore(correctionsFile, {}, "title corrections", problems);
  const titles = await readStore(file, {}, "titles", problems);

  // Without either file, Apple would be asked for titles that are known already.
  if (corrections && titles) {
    try {
      problems.push(
        ...(await updateTitles({
          state: titles,
          songs: accepted.flatMap((chart) => chart.songs),
          inUse,
          corrections,
          findTitle: createApple({ fetch, wait }),
          now,
          outOfTime,
          save: () => writeJson(file, titles),
        })),
      );
    } catch (error) {
      problems.push({ message: `Titles stopped: unexpected ${error.name}`, fails: true });
    }
  }
  return { titles, corrections: corrections ?? {} };
}

/** Reads a file with known results. A damaged one is left alone and reported, and gives null. */
async function readStore(file, empty, name, problems, fits = () => true) {
  try {
    const store = await readJson(file, empty);
    if (isObject(store) && fits(store)) return store;
  } catch {
    // Reported below.
  }
  problems.push({ message: `The stored ${name} are damaged`, fails: true });
  return null;
}
