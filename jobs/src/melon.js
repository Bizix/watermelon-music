import { selectAll, selectOne } from "css-select";
import { textContent } from "domutils";
import { parseDocument } from "htmlparser2";

const CLIENT_NAME = "chart-job/1.0";
const ART_PREFIX = "https://cdnimg.melon.co.kr/";
const MIN_SONGS = 90;
const TIMEOUT_MS = 20_000;
const RETRY_PAUSE_MS = 3_000;

/** A chart that could not be fetched or failed its checks. */
export class ChartError extends Error {}

/** Fetches one day chart page, trying once more after a network error or a 5xx answer. */
export async function fetchChartPage(code, { fetch, wait }) {
  const url = `https://www.melon.com/chart/day/index.htm?classCd=${code}`;
  let problem;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    if (attempt > 1) await wait(RETRY_PAUSE_MS);

    let response;
    try {
      response = await fetch(url, {
        headers: { "User-Agent": CLIENT_NAME },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) return await response.text();
    } catch {
      problem = "no answer";
      continue;
    }

    problem = `status ${response.status}`;
    if (response.status < 500) break;
  }

  throw new ChartError(problem);
}

/**
 * Reads a chart page and checks it.
 * `today` is the date in Seoul, and `previousDate` the kept chart's, both as YYYY-MM-DD. A page dated after today or before the kept chart is refused.
 */
export function readChart(html, { today, previousDate }) {
  const page = parseDocument(html);

  const chartDate = readDate(textOf(page, ".yyyymmdd .year"));
  if (!chartDate) throw new ChartError("no readable date");
  if (chartDate > today) throw new ChartError(`date ${chartDate} is in the future`);
  if (previousDate && chartDate < previousDate) {
    throw new ChartError(`date ${chartDate} is older than the kept chart`);
  }

  const songs = selectAll(".lst50, .lst100", page).map(readSong);

  if (songs.length < MIN_SONGS) throw new ChartError(`only ${songs.length} songs`);

  const ranks = new Set();
  for (const song of songs) {
    if (!song.rank) throw new ChartError("a song has no readable rank");
    if (ranks.has(song.rank)) throw new ChartError(`rank ${song.rank} appears twice`);
    ranks.add(song.rank);

    for (const field of ["songNumber", "title", "artist"]) {
      if (!song[field]) throw new ChartError(`rank ${song.rank} has no ${field}`);
    }
  }

  songs.sort((a, b) => a.rank - b.rank);
  return { chartDate, songs };
}

function readSong(row) {
  const songNumber = row.attribs["data-song-no"] ??
    selectOne('input[type="checkbox"][name="input_check"]', row)?.attribs.value;
  const album = textOf(row, ".rank03 > a");
  const art = selectOne(".image_typeAll img", row)?.attribs.src?.trim();

  return {
    rank: wholeNumber(textOf(row, ".rank")),
    movement: readMovement(row),
    songNumber: songNumber?.match(/^[1-9]\d*$/)?.[0],
    title: textOf(row, ".rank01 > span > a, .rank01 > span > span"),
    artist: readArtist(row),
    ...(album && { album }),
    ...(art?.startsWith(ART_PREFIX) && { art }),
  };
}

function readArtist(row) {
  const names = selectAll(".rank02 a", row)
    .map((link) => clean(textContent(link)))
    .filter(Boolean);
  // Each name is on the page twice: once visible and once in a hidden copy.
  if (names.length) return [...new Set(names)].join(", ");

  // "Various Artists" has no link, only text.
  return textOf(row, ".rank02 .checkEllipsis");
}

function readMovement(row) {
  if (selectOne(".rank_wrap .rank_new", row)) return { type: "new" };

  for (const type of ["up", "down"]) {
    if (!selectOne(`.rank_wrap .rank_${type}`, row)) continue;
    const by = wholeNumber(textOf(row, `.rank_wrap .${type}`));
    if (by) return { type, by };
  }

  // Also when the number cannot be read: a missing arrow is no reason to refuse a good chart.
  return { type: "same" };
}

/** The tidied text of the first match, or an empty text. */
function textOf(node, selector) {
  const match = selectOne(selector, node);
  return match ? clean(textContent(match)) : "";
}

function readDate(text) {
  const match = text.match(/^(\d{4})\.(\d{2})\.(\d{2})$/);
  if (!match) return null;

  const date = match.slice(1).join("-");
  const parsed = new Date(`${date}T00:00:00Z`);
  // Dates such as 2026-02-31 roll over instead of failing.
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date) ? date : null;
}

function wholeNumber(text) {
  return /^[1-9]\d*$/.test(text) ? Number(text) : null;
}

function clean(text) {
  return text.replace(/\s+/g, " ").trim();
}
