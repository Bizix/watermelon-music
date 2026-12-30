import assert from "node:assert/strict";
import { registerHooks } from "node:module";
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
      return Response.json({ items: found ? [{ id: { videoId: id }, snippet: { title: words, channelTitle: "Mina Vale" } }] : [] });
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
    () => Response.json({ items: [{ id: video(2) }], pageInfo: { totalResults: 1 } }),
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
    const web = pretendYouTube({ refuse: () => Response.json({ items: [{ id: { videoId }, snippet: { title: "Song 1", channelTitle: "Mina Vale" } }] }) });
    const { state } = await update({ charts: [[song(1)]], web });
    assert.deepEqual(state.songs, { 1: { searchedAt: NOON } });
  }
});

function result(number, title, channelTitle = "Dusk Records") {
  return { id: { videoId: video(number) }, snippet: { title, channelTitle } };
}

async function choose(items, track = song(1), apple) {
  const web = pretendYouTube({ refuse: () => Response.json({ items }) });
  const { state, problems } = await update({
    charts: [[track]], web, titles: { [track.songNumber]: { apple } },
  });
  assert.deepEqual(problems, []);
  assert.equal(web.requests.length, 1);
  assert.equal(new URL(web.requests[0].address).searchParams.get("maxResults"), "10");
  return state.songs[track.songNumber]?.youtubeId;
}

test("checks title and artist independently, even when only the tenth result matches", async () => {
  const items = [
    result(1, "Song 1 Official", "Another Artist"),
    result(2, "Song 2", "Mina Vale"),
    ...Array(7).fill(result(3, "Unrelated")),
    result(10, "MINA-VALE Song 1"),
  ];
  assert.equal(await choose(items), video(10));
});

test("matches clean titles, Latin brackets and Apple titles with a credited artist", async () => {
  const track = { ...song(1), artist: "한서린, Mina Vale", title: "별빛 아래 (Night Glow) (Feat. River)" };
  for (const item of [
    result(1, "NIGHT-glow", "Han Seo Rin - Topic"),
    result(1, "별빛아래", "한서린"),
    result(1, "Mina Vale - Star Fall"),
  ]) assert.equal(await choose([item], track, "Starfall"), video(1));
  assert.equal(await choose([result(1, "Quiet Lights", "Mina Vale")], {
    ...track, title: "Quiet Lights Part.2",
  }), video(1));
  assert.equal(await choose([result(1, "River", "Mina Vale")], track), undefined);
  assert.equal(await choose([result(1, "Skyward", "Mina Vale")], {
    ...track, title: "Skyward (feat. River) - Clean Ver.",
  }), video(1));
});

test("decodes search titles and channels as text", async () => {
  const track = { ...song(1), title: "It's Light & Air", artist: "Cloud's Pine" };
  const item = result(1, "&quot;It&#39;s Light &amp; Air&quot;", "Cloud&#39;s Pine - Topic");
  assert.equal(await choose([item], track), video(1));
});

test("short titles end at whole words on both sides", async () => {
  for (const [title, wrong] of [["With", "Without"], ["With", "Herewith"], ["0+0", "10+01"]]) {
    const track = { ...song(1), title };
    assert.equal(await choose([result(1, wrong, track.artist)], track), undefined);
    assert.equal(await choose([result(2, "[" + title + "]", track.artist)], track), video(2));
  }
});

test("rejects other content in English and Korean, even on a marked video", async () => {
  for (const note of [
    "Reaction", "Cover", "Karaoke", "Instrumental", "MR", "Fancam", "Behind the Scenes", "Making",
    "Teaser", "Dance Practice", "Sped Up", "Slowed", "1-hour loop", "BH2ND",
    "리액션", "커버", "노래방", "반주", "직캠", "비하인드", "메이킹", "티저", "안무 연습", "배속", "느리게", "1시간",
  ]) {
    assert.equal(await choose([result(1, "Mina Vale Song 1 MV " + note)]), undefined, note);
  }
  assert.equal(await choose([result(1, "Song 1 함께한 시간", "Mina Vale")]), video(1));
});

test("allows the song's own description and the artist's cover only for that exception", async () => {
  const item = result(1, "Mina Vale Song 1 (Instrumental)");
  assert.equal(await choose([item], { ...song(1), title: "Song 1 (Inst.)" }), video(1));
  assert.equal(await choose([result(1, "Song 1 Cover", "Mina Vale")]), video(1));
  assert.equal(await choose([result(1, "Song 1 Cover", "Mina Vale Fans")]), undefined);
  assert.equal(await choose([result(1, "Song 1 Cover Reaction", "Mina Vale")]), undefined);
});

test("prefers marked videos and Topic audio, then ordinary uploads, then live, in order", async () => {
  const live = result(1, "Song 1 Official Live", "Mina Vale");
  const other = result(2, "Mina Vale Song 1 Lyrics");
  const official = result(4, "Song 1 Official Audio", "Mina Vale");
  for (const item of [
    result(3, "Mina Vale Song 1 MV"), result(3, "Mina Vale Song 1 M/V"),
    result(3, "Mina Vale Song 1 Music Video"), result(3, "Song 1", "Mina Vale - Topic"),
    result(3, "Song 1 Official Audio", "Mina Vale"),
  ]) assert.equal(await choose([live, other, item, official]), video(3));
  assert.equal(await choose([live]), video(1));
  assert.equal(await choose([result(1, "Song 1 라이브", "Mina Vale"), other]), video(2));
});

test("a lyric upload loses to a later MV even on an unfamiliar channel", async () => {
  const lyrics = result(1, "Mina Vale Song 1 Lyrics", "Lantern Fans");
  const mv = result(2, "Mina Vale Song 1 MV", "QXZ9");
  assert.equal(await choose([lyrics, mv]), video(2));
  assert.equal(await choose([mv, result(3, "Song 1 Official", "Mina Vale")]), video(2));
});

test("Topic lyrics lose to a later music video", async () => {
  const lyrics = result(1, "Song 1 Official Lyric Visualizer", "Mina Vale - Topic");
  assert.equal(await choose([lyrics, result(2, "Mina Vale Song 1 MV")]), video(2));
  assert.equal(await choose([lyrics, result(3, "Mina Vale Song 1 Live")]), video(1));
});

test("official lyrics tie ordinary uploads and beat live performances", async () => {
  const ordinary = result(1, "Mina Vale Song 1", "Paper Sky");
  const live = result(3, "Mina Vale Song 1 Live");
  for (const note of ["Lyrics", "Lyric Video", "Lyric Visualizer", "Color Coded", "가사"]) {
    const lyrics = result(2, "Mina Vale Song 1 (Official " + note + ")", "Paper Music");
    assert.equal(await choose([lyrics, result(4, "Mina Vale Song 1 MV")]), video(4), note);
    assert.equal(await choose([ordinary, lyrics]), video(1), note);
    assert.equal(await choose([lyrics, ordinary]), video(2), note);
    assert.equal(await choose([live, lyrics]), video(2), note);
  }
});

test("artist covers allow both spellings together but no extra channel words", async () => {
  const track = { ...song(1), artist: "한서린 (Han Seo Rin)" };
  for (const channel of ["한서린 Han Seo Rin", "Official Han Seo Rin (한서린)", "한서린 Han Seo Rin Official"]) {
    assert.equal(await choose([result(1, "Song 1 Cover", channel)], track), video(1), channel);
    assert.equal(await choose([result(1, "Song 1 Cover", channel + " Fans")], track), undefined, channel);
  }
});

test("an unmatched search waits 30 days", async () => {
  const web = pretendYouTube({ refuse: () => Response.json({ items: [result(1, "Wrong")] }) });
  const charts = [[song(1)]];
  const { state } = await update({ charts, web });
  assert.deepEqual(state.songs[1], { searchedAt: NOON });
  await update({ state, charts, web, time: daysBefore(-29) });
  assert.equal(web.requests.length, 1);
  await update({ state, charts, web, time: daysBefore(-30) });
  assert.equal(web.requests.length, 2);
});

test("at 25 days only the ID matters, even if the video was renamed", async () => {
  const state = dueLinks(1);
  state.songs[1].checkedAt = daysBefore(25);
  const items = [{ id: video(1), snippet: { title: "Renamed", channelTitle: "Other" } }];
  const web = pretendYouTube({ refuse: () => Response.json({ items, pageInfo: { totalResults: 1 } }) });
  await update({ state, alsoInUse: ["1"], web });
  assert.deepEqual(state.songs[1], { youtubeId: video(1), checkedAt: NOON });
  assert.equal(new URL(web.requests[0].address).searchParams.get("part"), "id");
});

for (const [reason, answer] of [
  ["nextPageToken", { nextPageToken: "more", pageInfo: { totalResults: 1 } }],
  ["prevPageToken", { prevPageToken: "earlier", pageInfo: { totalResults: 1 } }],
  ["mismatched total", { pageInfo: { totalResults: 2 } }],
]) {
  test("preserves every link and check date on a partial answer: " + reason, async () => {
    const state = dueLinks(2);
    const before = structuredClone(state);
    const items = [{ id: video(1), snippet: { title: "Song 1", channelTitle: "Mina Vale" } }];
    const web = pretendYouTube({ refuse: () => Response.json({ items, ...answer }) });
    const { problems } = await update({ state, alsoInUse: ["1", "2"], web });
    assert.deepEqual(state, before);
    assert.deepEqual(problems, [{ message: "YouTube unavailable: partial answer", fails: false }]);
  });
}

test("does not start a recheck after the shared deadline", async () => {
  const web = pretendYouTube();
  await update({ state: dueLinks(1), charts: [[song(1)]], web, outOfTime: () => true });
  assert.equal(web.requests.length, 0);
});

test("video sound matches need three consonants, exact short names still match", async () => {
  const track = { ...song(1), artist: "민" };
  assert.equal(await choose([result(1, "Moon Song 1")], track), undefined);
  assert.equal(await choose([result(1, "민 Song 1")], track), video(1));
  assert.equal(await choose([result(1, "Song 1", "Li")], { ...track, artist: "Li" }), video(1));
  assert.equal(await choose([result(1, "Han Seo Rin Song 1")], { ...track, artist: "한서린" }), video(1));
});

test("sound alone never proves an artist owns a cover channel", async () => {
  const track = { ...song(1), artist: "한서린" };
  const cover = result(1, "한서린 Song 1 Cover", "Han Seo Rin");
  assert.equal(await choose([cover], track), undefined);
  assert.equal(await choose([cover], { ...track, artist: "한서린 (Han Seo Rin)" }), video(1));
});

for (const [title, wrong] of [["Light", "Moonlight"], ["Song 1", "Song 10"]]) {
  test("long title boundary for " + title, async () => {
    const track = { ...song(1), title };
    assert.equal(await choose([result(1, wrong, track.artist)], track), undefined);
    assert.equal(await choose([result(1, title + "!", track.artist)], track), video(1));
  });
}

test("one Latin letter in brackets is a video title", async () => {
  assert.equal(await choose([result(1, "Mina Vale X")], { ...song(1), title: "별 (X)" }), video(1));
});

test("a title containing Cover does not excuse another Cover label", async () => {
  const track = { ...song(1), title: "Under Cover" };
  assert.equal(await choose([result(1, "Mina Vale Under Cover")], track), video(1));
  const extra = result(1, "Mina Vale Under Cover (Cover)");
  assert.equal(await choose([extra], track), undefined);
  assert.equal(await choose([extra], { ...track, title: "별 (Under Cover)" }), undefined);
});

test("Live in a song name does not demote its MV", async () => {
  const track = { ...song(1), title: "How to Live" };
  const ordinary = result(1, "Mina Vale How to Live");
  const mv = result(2, "Mina Vale How-to-Live MV");
  assert.equal(await choose([ordinary, mv], track), video(2));
  assert.equal(await choose([result(3, "Mina Vale How to Live (Live)"), ordinary], track), video(1));
  assert.equal(await choose([result(4, "Mina Vale Song 1 Live")], { ...song(1), title: "Song 1 (Live)" }), video(4));
});

for (const label of [
  "reacting to", "reacts", "fan recorded", "fan recording", "speed down", "speed up",
  "0.75x", "1.25×", "1.25x", "60 minutes", "60 min",
]) {
  test("rejects an upload label unless it belongs to the title: " + label, async () => {
    const upload = result(1, "Mina Vale Song 1 " + label + " Official");
    assert.equal(await choose([upload, result(2, "Mina Vale Song 1 MV")]), video(2));
    assert.equal(await choose([upload]), undefined);
    assert.equal(await choose([upload], { ...song(1), title: "Song 1 " + label }), video(1));
  });
}

for (const label of [
  "Behind the Scenes", "Making Of", "1-hour loop", "Teaser", "Cover", "Live", "Inst.",
  "Sped Up", "Slowed", "Dance Practice", "Reaction", "Fan Recording", "Fancam",
]) {
  test("a bracketed label alone cannot identify the song: " + label, async () => {
    const track = { ...song(1), title: "별 (" + label + ")" };
    assert.equal(await choose([result(1, "Other (" + label + ")", track.artist)], track), undefined, label);
    assert.equal(await choose([result(2, "별 (" + label + ")", track.artist)], track), video(2), label);
  });
}

test("X needs a title separate from the collaboration credit", async () => {
  const track = { ...song(1), title: "X", artist: "Mina Vale, River" };
  assert.equal(await choose([result(1, "Mina Vale x River - Other MV")], track), undefined);
  assert.equal(await choose([result(2, "Mina Vale x River - X MV")], track), video(2));
});

test("a repeated ID preserves every link and stops searches", async () => {
  const state = dueLinks(2);
  const before = structuredClone(state);
  const item = { id: video(1) };
  const web = pretendYouTube({ refuse: () => Response.json({ items: [item, item], pageInfo: { totalResults: 2 } }) });
  const { problems } = await update({ state, charts: [songs(1, 3)], web });
  assert.deepEqual(state, before);
  assert.match(problems[0].message, /YouTube unavailable/);
  assert.equal(web.requests.length, 1);
});

test("an echoed all-letter key is absent from error reasons", async () => {
  const key = "InventedTestKey";
  const web = pretendYouTube({ refuse: () => googleError(403, key, "Prefix" + key) });
  const youtube = createYouTube({ key, fetch: web.fetch });
  const { problems } = await update({ charts: [[song(1)]], web, youtube });
  assert.equal(problems[0].message.includes(key), false);
  assert.equal(problems[0].fails, true);
});

test("day 24 is too early for a recheck", async () => {
  const state = dueLinks(1);
  state.songs[1].checkedAt = daysBefore(24);
  const web = pretendYouTube();
  await update({ state, charts: [[song(1)]], web });
  assert.equal(web.requests.length, 0);
});

test("search requests the snippet part", async () => {
  const web = pretendYouTube();
  await update({ charts: [[song(1)]], web });
  assert.equal(new URL(web.requests[0].address).searchParams.get("part"), "snippet");
});

for (const marker of ["M/V", "MV"]) {
  test("video marker cannot prove an artist or title: " + marker, async () => {
    const item = result(1, "Mina Vale Song 1 [" + marker + "]");
    const name = marker === "M/V" ? "V" : "MV";
    assert.equal(await choose([item], { ...song(1), artist: name }), undefined);
    assert.equal(await choose([item], { ...song(1), title: name }), undefined);
    assert.equal(await choose([result(2, "Song 1", marker)], { ...song(1), artist: name }), undefined);
  });
}

test("self-titled songs need separate artist evidence", async () => {
  const track = { ...song(1), title: "Mina Vale" };
  assert.equal(await choose([result(1, "Mina Vale MV")], track), undefined);
  assert.equal(await choose([result(2, "Mina Vale - Mina Vale MV")], track), video(2));
  assert.equal(await choose([result(3, "Mina Vale MV", "Mina Vale")], track), video(3));
});

test("repeated whole titles leave separate Cover and Live labels intact", async () => {
  const track = { ...song(1), title: "Under Cover" };
  const repeated = "Mina Vale Under Cover / UNDER-COVER";
  assert.equal(await choose([result(1, repeated)], track), video(1));
  assert.equal(await choose([result(2, repeated + " Cover")], track), undefined);
  assert.equal(await choose([result(3, "Mina Vale Under Cover Thunder Cover")], track), undefined);

  const live = { ...track, title: "How to Live" };
  const other = result(1, "Mina Vale How to Live");
  const title = "Mina Vale How to Live / How-to-Live MV";
  assert.equal(await choose([other, result(2, title)], live), video(2));
  assert.equal(await choose([result(2, title + " Live"), other], live), video(1));
});

test("bracket titles are removed along with the main name", async () => {
  const track = { ...song(1), title: "별 (Under Cover)" };
  const title = "Mina Vale 별 (Under Cover) Under-Cover";
  assert.equal(await choose([result(1, title)], track), video(1));
  assert.equal(await choose([result(2, title + " Cover")], track), undefined);

  const live = { ...song(1), title: "별 (How to Live)" };
  const other = result(1, "Mina Vale 별");
  const mv = "Mina Vale 별 (How to Live) MV";
  assert.equal(await choose([other, result(2, mv)], live), video(2));
  assert.equal(await choose([result(2, mv + " Live"), other], live), video(1));
});

test("named instrumental version permits an instrumental label", async () => {
  const track = { ...song(1), title: "Sky - Instrumental Ver." };
  assert.equal(await choose([result(1, "Mina Vale Sky (Instrumental)")], track), video(1));
});

test("reverse artist lookup uses only unique spellings and only for videos", async (t) => {
  const names = { 달빛단: "Tin Kites", 별빛단: "Bright Duo", 바람단: "Bright Duo" };
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (!specifier.endsWith("/artistNames.json")) return next(specifier, context);
      return { shortCircuit: true, url: "data:application/json," + encodeURIComponent(JSON.stringify(names)) };
    },
  });
  t.after(() => hook.deregister());
  const { mentionsArtist, artistChannel, sameArtist } = await import("../src/artistMatch.js?invented");
  assert.equal(mentionsArtist("TIN KITES", "달빛단 Song 1"), true);
  assert.equal(artistChannel("Tin Kites", "달빛단 Official"), true);
  assert.equal(sameArtist("Tin Kites", "달빛단"), false);
  for (const name of ["별빛단", "바람단"]) {
    assert.equal(mentionsArtist("Bright Duo", name), false);
    assert.equal(artistChannel("Bright Duo", name), false);
  }
});

test("honorifics do not mark karaoke", async () => {
  assert.equal(await choose([result(1, "Mina Vale Song 1 Mr. Harbor OST")]), video(1));
  assert.equal(await choose([result(1, "Mr. Birch Song 1")], { ...song(1), artist: "Mr. Birch" }), video(1));
  assert.equal(await choose([result(1, "Mina Vale Song 1 MR")]), undefined);
});

test("a collaboration after a number is not a speed multiplier", async () => {
  const track = { ...song(1), artist: "Ridge 5, Ash" };
  assert.equal(await choose([result(1, "Ridge 5 x Ash Song 1")], track), video(1));
  assert.equal(await choose([result(1, "Ridge 5 Song 1 1.25x")], track), undefined);
});

test("only trailing artist brackets give a separate video name", async () => {
  for (const [artist, fragment] of [["(Q)Stone", "Q"], ["(달빛)물결", "달빛"], ["Tin(Fog)Kites", "Fog"]]) {
    assert.equal(await choose([result(1, fragment + " Song 1")], { ...song(1), artist }), undefined);
  }
  for (const [artist, alias] of [["달빛단(Tin Kites)", "Tin Kites"], ["Tin Kites(달빛단)", "달빛단"],
    ["달빛단(T.K.)", "T.K."], ["Tin Kites (달빛단)", "달빛단"]]) {
    assert.equal(await choose([result(1, alias + " Song 1")], { ...song(1), artist }), video(1));
  }
});

test("Latin titles cannot match on bracket labels alone", async () => {
  const track = { ...song(1), title: "Eighth (Explicit)" };
  assert.equal(await choose([result(1, "Mina Vale Seventh (Explicit)")], track), undefined);
  for (const title of ["별 (X)", "눈빛 (Snow Light)", "星 (Snow Light)", "ほし (Snow Light)"]) {
    const alias = title.includes("(X)") ? "X" : "Snow Light";
    assert.equal(await choose([result(1, "Mina Vale " + alias)], { ...track, title }), video(1));
  }
});

for (const label of ["Behind", "Trailer", "Preview", "Nightcore", "Loop", "반복", "3 hours", "10-hour", "2시간"]) {
  test("extra upload label " + label, async () => {
    assert.equal(await choose([result(1, "Mina Vale Song 1 " + label)]), undefined);
    const title = "Dream " + label;
    assert.equal(await choose([result(1, "Mina Vale " + title)], { ...song(1), title }), video(1));
    assert.equal(await choose([result(1, "Mina Vale Sky " + label)], {
      ...song(1), title: "Sky (" + label + " Ver.)",
    }), video(1));
  });
}

test("a separate loop label still counts beside an artist name containing Loop", async () => {
  const track = { ...song(1), artist: "Loop Garden" };
  assert.equal(await choose([result(1, "Loop Garden Song 1 Loop")], track), undefined);
  assert.equal(await choose([result(1, "Loop Garden Song 1")], track), video(1));
});

test("common video words do not supply an artist by sound", async () => {
  const item = result(1, "Song 1 Official", "Channel");
  assert.equal(await choose([item], { ...song(1), artist: "채널" }), undefined);
  assert.equal(await choose([item], { ...song(1), artist: "Channel" }), video(1));
  assert.equal(await choose([result(1, "Song 1 Music")], { ...song(1), artist: "뮤직" }), undefined);
});

test("Latin accents are optional on either side of a title match", async () => {
  for (const [title, name] of [["Lúmina", "Lumina"], ["Deja Bleu", "Déjà Bleu"]]) {
    assert.equal(await choose([result(1, "Mina Vale " + name)], { ...song(1), title }), video(1));
  }
});

test("joined Korean and Latin text leaves the Korean name intact", async () => {
  assert.equal(await choose([result(1, "Song 1", "한서린Official")], { ...song(1), artist: "한서린" }), video(1));
  assert.equal(await choose([result(1, "Mina Vale 별Official")], { ...song(1), title: "별" }), video(1));
});

test("a refused song shared across charts only spends one search per run", async () => {
  const web = pretendYouTube({
    refuse: (url) => url.searchParams.get("q").startsWith("Song 1 ") && googleError(400, "invalidParameter"),
  });
  const charts = [[song(1)], [song(1)], [song(1), song(2)]];
  const { state, problems } = await update({ charts, web });
  assert.equal(problems.length, 1);
  assert.equal(state.searches.count, 2);
  assert.equal(state.songs[2].youtubeId, video(9001));
  await update({ state, charts, web });
  assert.equal(state.searches.count, 3);
});

test("a bracketed nightcore version allows its own label only", async () => {
  const track = { ...song(1), title: "Sky (Nightcore)" };
  assert.equal(await choose([result(1, "Mina Vale Sky Nightcore")], track), video(1));
  assert.equal(await choose([result(1, "Mina Vale Sky Nightcore Trailer")], track), undefined);
});
