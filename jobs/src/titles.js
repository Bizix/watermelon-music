import { romanize } from "es-hangul";

import { sameArtist } from "./artistMatch.js";

const APPLE = "https://itunes.apple.com/search";
const PAUSE_MS = 3_100; // Apple allows about 20 requests a minute.
const TIMEOUT_MS = 20_000;
const MAX_FAILURES = 3;
const KEEP_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const HANGUL = /\p{Script=Hangul}/u;
const EAST_ASIAN = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const LATIN_WORD = /\p{Script=Latin}{2}/u;

const VERSION = "inst|instrumental|remix|ver|version|ost|remaster(?:ed)?|karaoke";
// These also end ordinary titles, such as "How to Live", so outside brackets they need a dash or comma before them.
const DOUBTFUL_VERSION = "live|mix|acoustic|edit|mr|demo";
const PART = "(?:part|pt|vol)\\.?\\s*\\d+";
const NUMBER = `(?:\\s*(?:${PART}|\\d+))?`;

const CREDIT_NOTE = /^(?:feat|ft|with|prod|narr)\b/i;
const VERSION_NOTE = new RegExp(`\\b(?:(?:${VERSION}|${DOUBTFUL_VERSION})\\.?${NUMBER}|${PART})\\s*$`, "i");
// "with" outside brackets stays, because it is often part of a title.
const TRAILING_CREDIT = /\s(?:feat|ft|prod)\b\.?.*$/i;
const TRAILING_VERSION = new RegExp(
  `(?:[\\s,:~-]+(?:(?:${VERSION})\\.?${NUMBER}|${PART})|\\s*[,:~-]\\s*(?:${DOUBTFUL_VERSION})\\.?${NUMBER})\\s*$`,
  "i",
);

/** The second title line of a song, or undefined when it needs none. */
export function secondTitle({ songNumber, title }, { corrections, apple }) {
  if (readsInLatin(title)) return undefined;
  if (Object.hasOwn(corrections, songNumber)) return corrections[songNumber] || undefined;
  if (apple) return apple;

  const { outside } = splitBrackets(withoutNotes(title));
  if (!HANGUL.test(outside)) return undefined;
  const text = romanize(outside);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** True when the title is in Latin letters outside its brackets, or has its own Latin title in brackets. */
function readsInLatin(title) {
  const { outside, brackets } = splitBrackets(withoutNotes(title));
  if (!EAST_ASIAN.test(outside)) return true;
  return brackets.some((text) => LATIN_WORD.test(text) && !EAST_ASIAN.test(text));
}

/** The title without credits and version notes, such as (feat. ...), (Inst.) or Part.2. */
function withoutNotes(title) {
  const { outside, brackets } = splitBrackets(title);
  let rest = outside.replace(TRAILING_CREDIT, "");
  while (TRAILING_VERSION.test(rest)) rest = rest.replace(TRAILING_VERSION, "");
  const kept = brackets.filter((text) => !isNote(text)).map((text) => `(${text})`);
  return [rest.trim(), ...kept].filter(Boolean).join(" ");
}

/** For the text of one bracket. */
function isNote(text) {
  return CREDIT_NOTE.test(text) || isVersionNote(text);
}

function isVersionNote(text) {
  return VERSION_NOTE.test(text.replace(TRAILING_CREDIT, ""));
}

function isVersion(title) {
  const { outside, brackets } = splitBrackets(title);
  return TRAILING_VERSION.test(outside.replace(TRAILING_CREDIT, "")) || brackets.some(isVersionNote);
}

/** Splits a title into the text outside its brackets and the text of each outer bracket. */
function splitBrackets(title) {
  const brackets = [];
  let outside = "";
  let inside = "";
  let depth = 0;

  for (const character of plainWidth(title)) {
    if ("([".includes(character)) {
      if (depth > 0) inside += character;
      depth += 1;
    } else if (")]".includes(character) && depth > 0) {
      depth -= 1;
      if (depth > 0) {
        inside += character;
      } else {
        brackets.push(tidy(inside));
        inside = "";
        outside += " ";
      }
    } else if (depth > 0) {
      inside += character;
    } else {
      outside += character;
    }
  }

  // A bracket that is never closed counts as ordinary text, and so does a title that is all brackets.
  if (inside) outside += ` ${inside}`;
  if (!tidy(outside)) return { outside: brackets.join(" "), brackets: [] };
  return { outside: tidy(outside), brackets };
}

/** Wide letters and brackets as ordinary ones. Leaves single Korean letters whole, which NFKC would not. */
function plainWidth(text) {
  return text.normalize("NFC").replace(/[\uFF01-\uFF5E]/g, (letter) => letter.normalize("NFKC"));
}

function tidy(text) {
  return text.replace(/\s+/g, " ").trim();
}

/** Asks Apple's US store for the English title of one song at a time. */
export function createApple({ fetch, wait }) {
  let asked = false;

  /** The English title, or null when Apple has none by this artist. Throws when Apple gives no usable answer. */
  return async function findTitle({ title, artist }) {
    if (asked) await wait(PAUSE_MS);
    asked = true;

    const params = new URLSearchParams({
      term: `${withoutNotes(title)} ${artist}`,
      country: "US",
      media: "music",
      entity: "song",
      limit: "10",
    });
    const response = await fetch(`${APPLE}?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const { results } = await response.json();
    if (!Array.isArray(results)) throw new Error("unexpected answer");

    for (const { trackName, artistName } of results) {
      if (typeof trackName !== "string" || typeof artistName !== "string") continue;
      if (!LATIN_WORD.test(trackName) || EAST_ASIAN.test(trackName)) continue;
      if (isVersion(trackName) && !isVersion(title)) continue;
      if (sameArtist(artist, artistName)) return withoutNotes(trackName) || trackName;
    }
    return null;
  };
}

/**
 * Asks for the titles that are missing and changes `state` in place.
 * Songs with a Latin title or a correction are never asked about. Returns the problems found.
 */
export async function updateTitles({ state, songs, inUse, corrections, findTitle, now, outOfTime, save }) {
  let failures = 0;

  for (const song of songs) {
    const { songNumber, title } = song;
    if (readsInLatin(title) || Object.hasOwn(corrections, songNumber)) continue;
    const known = state[songNumber];
    if (known && (known.apple || age(known.checkedAt, now) < KEEP_DAYS)) continue;
    if (outOfTime()) break;

    let apple;
    try {
      apple = await findTitle(song);
    } catch {
      failures += 1;
      if (failures === MAX_FAILURES) break;
      continue;
    }

    failures = 0;
    state[songNumber] = { ...(apple && { apple }), checkedAt: now().toISOString() };
    await save();
  }

  for (const [songNumber, { checkedAt }] of Object.entries(state)) {
    if (!inUse.has(songNumber) && age(checkedAt, now) >= KEEP_DAYS) delete state[songNumber];
  }
  await save();

  return failures === MAX_FAILURES
    ? [{ message: "Apple gave no answer three times in a row, so some titles are romanized for now", fails: false }]
    : [];
}

function age(time, now) {
  return (now().getTime() - new Date(time).getTime()) / DAY_MS;
}
