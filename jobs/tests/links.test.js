import assert from "node:assert/strict";
import { test } from "node:test";

import { emptyLinks, updateLinks } from "../src/links.js";
import { createYouTube } from "../src/youtube.js";

const NOON = "2026-12-28T20:00:00.000Z"; // noon in California
const KEY = "test-key-not-real";

const video = (number) => `video${String(number).padStart(6, "0")}`;
const song = (number) => ({ songNumber: String(number), title: `Song ${number}`, artist: "Mina Vale" });
const songs = (from, count) => Array.from({ length: count }, (_, index) => song(from + index));
const daysBefore = (days, time = NOON) => new Date(Date.parse(time) - days * 86_400_000).toISOString();

/** A pretend YouTube. Every search finds a video unless its words are in `nothingFor`. */
function pretendYouTube({ dead = [], nothingFor = [], refuse } = {}) {
  const searches = [];
  const checks = [];
  const requests = [];

  async function fetch(address, options) {
    const url = new URL(address);
    requests.push({ address, options });
    const refused = refuse?.(url, requests.length);
    if (refused) return refused;

    if (url.pathname.endsWith("/search")) {
      const words = url.searchParams.get("q");
      searches.push(words);
      const found = !nothingFor.some((title) => words.startsWith(`${title} `));
      const id = video(9000 + searches.length);
      return Response.json({ items: found ? [{ id: { videoId: id } }] : [] });
    }

    const ids = url.searchParams.get("id").split(",");
    checks.push(ids);
    const items = ids.filter((id) => !dead.includes(id)).map((id) => ({ id }));
    return Response.json({ items, pageInfo: { totalResults: items.length } });
  }

  return { fetch, searches, checks, requests };
}

const googleError = (status, reason, detail) =>
  Response.json(
    { error: { code: status, message: `secret ${KEY}`, errors: [{ reason }], details: [{ reason: detail }] } },
    { status },
  );

async function update({ state = emptyLinks(), charts = [], alsoInUse = [], web, time = NOON, ...rest }) {
  const saves = [];
  const problems = await updateLinks({
    state,
    charts: charts.map((list) => ({ songs: list })),
    inUse: new Set([...charts.flat().map((entry) => entry.songNumber), ...alsoInUse]),
    youtube: createYouTube({ key: KEY, fetch: web.fetch }),
    now: () => new Date(time),
    outOfTime: () => false,
    save: async () => saves.push(structuredClone(state)),
    ...rest,
  });
  return { state, problems, saves };
}

test("searches only for songs without a link, in chart order and once per song", async () => {
  const web = pretendYouTube();
  const state = emptyLinks();
  state.songs["2"] = { youtubeId: video(2), checkedAt: NOON };

  await update({ state, charts: [[song(3), song(2)], [song(1), song(3)]], web });

  assert.deepEqual(web.searches, ["Song 3 Mina Vale music video", "Song 1 Mina Vale music video"]);
  assert.deepEqual(state.songs["3"], { youtubeId: video(9001), checkedAt: NOON, searchedAt: NOON });
  assert.equal(state.songs["2"].youtubeId, video(2));
});

test("stops at 90 searches a day across two runs, and starts again after midnight in California", async () => {
  const web = pretendYouTube();
  const { state, problems } = await update({ charts: [songs(1, 60)], web });
  await update({ state, charts: [songs(1, 200)], web });
  assert.equal(web.searches.length, 90);
  assert.deepEqual(problems, []);

  // Already the next day in UTC, still the same day in California.
  await update({ state, charts: [songs(1, 200)], web, time: "2026-12-29T07:59:00.000Z" });
  assert.equal(web.searches.length, 90);

  await update({ state, charts: [songs(1, 200)], web, time: "2026-12-29T08:01:00.000Z" });
  assert.equal(web.searches.length, 180);
});

test("saves each count before the search is sent", async () => {
  const state = emptyLinks();
  let savedCount = 0;
  const countsWhenSent = [];
  const web = pretendYouTube({
    refuse: () => {
      countsWhenSent.push(savedCount);
    },
  });
  const save = async () => {
    savedCount = state.searches.count;
  };
  await update({ state, charts: [songs(1, 3)], web, save });
  assert.deepEqual(countsWhenSent, [1, 2, 3]);
});

test("waits 30 days after a search that found nothing", async () => {
  const web = pretendYouTube({ nothingFor: ["Song 1"] });
  const { state } = await update({ charts: [[song(1)]], web });
  assert.deepEqual(state.songs["1"], { searchedAt: NOON });

  await update({ state, charts: [[song(1)]], web, time: daysBefore(-29) });
  assert.equal(web.searches.length, 1);
  await update({ state, charts: [[song(1)]], web, time: daysBefore(-30) });
  assert.equal(web.searches.length, 2);
});

test("checks links in use before 30 days pass, and replaces a dead one in the same run", async () => {
  const web = pretendYouTube({ dead: [video(2)] });
  const state = emptyLinks();
  state.songs["1"] = { youtubeId: video(1), checkedAt: daysBefore(26), searchedAt: daysBefore(26) };
  state.songs["2"] = { youtubeId: video(2), checkedAt: daysBefore(26), searchedAt: daysBefore(26) };
  state.songs["3"] = { youtubeId: video(3), checkedAt: daysBefore(20) };
  state.songs["4"] = { youtubeId: video(4), checkedAt: daysBefore(26) };

  await update({ state, charts: [songs(1, 3)], alsoInUse: ["4"], web });

  assert.deepEqual(web.checks, [[video(1), video(2), video(4)]]);
  assert.equal(state.songs["1"].checkedAt, NOON);
  assert.equal(state.songs["2"].youtubeId, video(9001));
  assert.equal(state.songs["3"].checkedAt, daysBefore(20));
});

test("asks about at most 50 links at a time", async () => {
  const web = pretendYouTube();
  const state = emptyLinks();
  for (const { songNumber } of songs(1, 120)) {
    state.songs[songNumber] = { youtubeId: video(songNumber), checkedAt: daysBefore(26) };
  }
  await update({ state, alsoInUse: Object.keys(state.songs), web });
  assert.deepEqual(web.checks.map((ids) => ids.length), [50, 50, 20]);
});

test("a partial, broken or failed answer marks nothing dead", async () => {
  const answers = [
    () => Response.json({ items: [], pageInfo: { totalResults: 1 } }),
    () => Response.json({ items: [] }),
    () => Response.json({}),
    () => new Response("<html>", { status: 200 }),
    () => new Response("", { status: 503 }),
    () => {
      throw new TypeError("fetch failed");
    },
  ];
  for (const refuse of answers) {
    const state = emptyLinks();
    state.songs["1"] = { youtubeId: video(1), checkedAt: daysBefore(26) };
    const { problems } = await update({ state, charts: [[song(1), song(2)]], web: pretendYouTube({ refuse }) });
    assert.deepEqual(state.songs, { 1: { youtubeId: video(1), checkedAt: daysBefore(26) } });
    assert.equal(problems.length, 1);
    assert.equal(problems[0].fails, false);
  }
});

test("drops links and empty searches of songs in no chart after 30 days", async () => {
  const state = emptyLinks();
  state.songs["1"] = { youtubeId: video(1), checkedAt: daysBefore(30), searchedAt: daysBefore(60) };
  state.songs["2"] = { youtubeId: video(2), checkedAt: daysBefore(10), searchedAt: daysBefore(40) };
  state.songs["3"] = { searchedAt: daysBefore(30) };
  state.songs["4"] = { searchedAt: daysBefore(29) };
  const web = pretendYouTube();
  await update({ state, web });
  assert.deepEqual(Object.keys(state.songs), ["2", "4"]);
  assert.deepEqual(web.checks, []);
});

test("keeps a link in use while YouTube is down, however old its last check is", async () => {
  const state = emptyLinks();
  state.songs["1"] = { youtubeId: video(1), checkedAt: daysBefore(40) };
  await update({ state, charts: [[song(1)]], web: pretendYouTube({ refuse: () => new Response("", { status: 503 }) }) });
  assert.equal(state.songs["1"].youtubeId, video(1));
});

test("a daily limit stops quietly, and a refused key fails the run", async () => {
  const cases = [
    [() => googleError(403, "quotaExceeded"), false],
    [() => googleError(403, "rateLimitExceeded"), false],
    [() => googleError(429, "somethingNew"), false],
    [() => googleError(403, "accessNotConfigured"), true],
    [() => googleError(400, "keyInvalid"), true],
    [() => googleError(400, "badRequest", "API_KEY_INVALID"), true],
    [() => googleError(401, "unauthorized"), true],
  ];
  for (const [refuse, fails] of cases) {
    const web = pretendYouTube({ refuse });
    const { problems, state } = await update({ charts: [songs(1, 5)], web });
    assert.equal(web.requests.length, 1);
    assert.deepEqual(state.songs, {});
    assert.equal(problems.length, 1);
    assert.equal(problems[0].fails, fails, problems[0].message);
    assert.equal(problems[0].message.includes(KEY), false);
  }
});

test("a key that is not set fails the run without a request", async () => {
  const web = pretendYouTube();
  const { problems } = await update({
    charts: [[song(1)]],
    web,
    youtube: createYouTube({ key: undefined, fetch: web.fetch }),
  });
  assert.equal(web.requests.length, 0);
  assert.equal(problems[0].fails, true);
});

test("one search that YouTube cannot answer does not stop the others", async () => {
  const web = pretendYouTube({ refuse: (_url, count) => count === 1 && googleError(400, "invalidParameter") });
  const { state, problems } = await update({ charts: [songs(1, 2)], web });
  assert.equal(problems.length, 1);
  assert.equal(problems[0].fails, false);
  assert.equal("1" in state.songs, false);
  assert.ok(state.songs["2"].youtubeId);
});

test("stops after three refused searches in a row and marks no song as searched", async () => {
  const web = pretendYouTube({ refuse: () => googleError(400, "invalidParameter") });
  const { state } = await update({ charts: [songs(1, 10)], web });
  assert.equal(web.requests.length, 3);
  assert.deepEqual(state.songs, {});
});

test("refused searches with a good one between them do not add up", async () => {
  const web = pretendYouTube({ refuse: (_url, count) => count % 2 === 1 && googleError(400, "invalidParameter") });
  await update({ charts: [songs(1, 8)], web });
  assert.equal(web.requests.length, 8);
});

test("sends the key as a header, never in the address", async () => {
  const web = pretendYouTube();
  await update({ charts: [[song(1)]], web });
  assert.equal(web.requests[0].options.headers["X-Goog-Api-Key"], KEY);
  assert.equal(web.requests[0].address.includes(KEY), false);
});

test("stops searching when the run is out of time", async () => {
  const web = pretendYouTube();
  await update({ charts: [songs(1, 5)], web, outOfTime: () => web.searches.length >= 2 });
  assert.equal(web.searches.length, 2);
});

function dueLinks(count) {
  const state = emptyLinks();
  for (const { songNumber } of songs(1, count)) state.songs[songNumber] = { youtubeId: video(songNumber), checkedAt: daysBefore(26) };
  return state;
}

test("does not believe that 10 or more videos are all gone, and keeps their links", async () => {
  const state = dueLinks(10);
  const before = structuredClone(state.songs);
  const web = pretendYouTube({ dead: songs(1, 10).map(({ songNumber }) => video(songNumber)) });
  const { problems } = await update({ state, charts: [songs(1, 11)], web });
  assert.deepEqual(state.songs, before);
  assert.deepEqual(problems, [{ message: "YouTube unavailable: none of 10 videos found", fails: false }]);
  assert.equal(web.searches.length, 0);
});

test("believes that 9 videos are gone, and that 9 of 10 are", async () => {
  for (const count of [9, 10]) {
    const state = dueLinks(count);
    const web = pretendYouTube({ dead: songs(1, 9).map(({ songNumber }) => video(songNumber)) });
    const { problems } = await update({ state, alsoInUse: Object.keys(state.songs), web });
    assert.deepEqual(problems, []);
    assert.deepEqual(Object.keys(state.songs), count === 10 ? ["10"] : []);
  }
});

test("a key that cannot be sent fails the run and is not repeated", async () => {
  for (const key of ["test-key\nnot-real", "test-key-\uD0A4", "test key"]) {
    const web = pretendYouTube();
    const { problems } = await update({ charts: [[song(1)]], web, youtube: createYouTube({ key, fetch: web.fetch }) });
    assert.equal(web.requests.length, 0);
    assert.deepEqual(problems, [{ message: "YouTube key: holds a character that no key has", fails: true }]);
  }
});

test("a video ID in the wrong form counts as nothing found", async () => {
  for (const videoId of ["short", "video000001&x=1", undefined]) {
    const web = pretendYouTube({ refuse: () => Response.json({ items: [{ id: { videoId } }] }) });
    const { state } = await update({ charts: [[song(1)]], web });
    assert.deepEqual(state.songs, { 1: { searchedAt: NOON } });
  }
});
