import assert from "node:assert/strict";
import { test } from "node:test";

import { ChartError, fetchChartPage, readChart } from "../src/melon.js";
import { samplePage, sampleSongs } from "./samplePage.js";

const today = "2026-12-28";

function changed(index, change) {
  const songs = sampleSongs();
  songs[index] = { ...songs[index], ...change };
  return samplePage(songs);
}

test("reads the date and every song field in rank order", () => {
  const songs = sampleSongs();
  songs[0].movement = { type: "new" };
  songs[1].movement = { type: "up", by: 12 };
  songs[2] = { ...songs[2], movement: { type: "down", by: 3 }, artists: ["Mina Vale", "Otis &amp; Fern"] };
  const chart = readChart(samplePage(songs.toReversed()), { today });

  assert.equal(chart.chartDate, "2026-12-27");
  assert.equal(chart.songs.length, 100);
  assert.deepEqual(chart.songs[0], {
    rank: 1,
    movement: { type: "new" },
    songNumber: "1000",
    title: "Paper Lantern 1",
    artist: "The Tin Kites",
    album: "Attic Lights",
    art: "https://cdnimg.melon.co.kr/cm2/album/images/1000_500.jpg",
  });
  assert.deepEqual(chart.songs[1].movement, { type: "up", by: 12 });
  assert.deepEqual(chart.songs[2].movement, { type: "down", by: 3 });
  assert.equal(chart.songs[2].artist, "Mina Vale, Otis & Fern");
  assert.deepEqual(chart.songs[3].movement, { type: "same" });
});

test("reads a song that cannot be played using its checkbox number", () => {
  const page = changed(44, {
    title: "Locked&nbsp;Door",
    unplayable: true,
    movement: { type: "down", by: 2 },
  });
  assert.deepEqual(readChart(page, { today }).songs[44], {
    rank: 45,
    movement: { type: "down", by: 2 },
    songNumber: "1044",
    title: "Locked Door",
    artist: "The Tin Kites",
    album: "Attic Lights",
    art: "https://cdnimg.melon.co.kr/cm2/album/images/1044_500.jpg",
  });
});

test("prefers the row number when the checkbox differs", () => {
  const page = samplePage().replace('value="1000"', 'value="2000"');
  assert.equal(readChart(page, { today }).songs[0].songNumber, "1000");
});

test("shows no movement when its number cannot be read", () => {
  const chart = readChart(changed(4, { movement: { type: "up", by: "?" } }), { today });
  assert.deepEqual(chart.songs[4].movement, { type: "same" });
});

test("reads an artist that has no link", () => {
  const chart = readChart(changed(4, { artistText: "Various&nbsp;Artists" }), { today });
  assert.equal(chart.songs[4].artist, "Various Artists");
});

test("leaves out a missing album, missing art and art from another site", () => {
  const { songs } = readChart(changed(0, { album: "", art: "" }), { today });
  assert.equal("album" in songs[0], false);
  assert.equal("art" in songs[0], false);

  const other = readChart(changed(0, { art: "https://cdnimg.melon.co.kr.example.test/a.jpg" }), { today });
  assert.equal("art" in other.songs[0], false);
});

test("accepts 90 songs, a gap in the ranks and the same date again", () => {
  const songs = sampleSongs().slice(10);
  const chart = readChart(samplePage(songs), { today, previousDate: "2026-12-27" });
  assert.equal(chart.songs.length, 90);
  assert.equal(chart.songs[0].rank, 11);
});

const refused = {
  "89 songs": [samplePage(sampleSongs(89)), /only 89 songs/],
  "a repeated rank": [changed(5, { rank: 5 }), /rank 5 appears twice/],
  "a row without a rank": [changed(5, { rank: "" }), /no readable rank/],
  "a missing title": [changed(5, { title: " " }), /rank 6 has no title/],
  "a missing artist": [changed(5, { artists: [] }), /rank 6 has no artist/],
  "a missing song number": [changed(5, { songNumber: "" }), /rank 6 has no songNumber/],
  "an empty checkbox without a row number": [changed(44, { unplayable: true, songNumber: "" }), /rank 45 has no songNumber/],
  "a zero checkbox number": [changed(44, { unplayable: true, songNumber: "0" }), /rank 45 has no songNumber/],
  "a song number that is not a number": [changed(5, { songNumber: "12a" }), /rank 6 has no songNumber/],
  "no date": [samplePage(sampleSongs(), ""), /no readable date/],
  "an impossible date": [samplePage(sampleSongs(), "2026.02.31"), /no readable date/],
  "a date in the future": [samplePage(sampleSongs(), "2027.12.27"), /2027-12-27 is in the future/],
  "an older date": [samplePage(sampleSongs(), "2026.12.25"), /older than the kept chart/],
  "an unrelated page": ["<html><body>Busy</body></html>", /no readable date/],
};

for (const [name, [page, message]] of Object.entries(refused)) {
  test(`refuses ${name}`, () => {
    assert.throws(
      () => readChart(page, { today, previousDate: "2026-12-26" }),
      (error) => error instanceof ChartError && message.test(error.message),
    );
  });
}

function fakeFetch(answers) {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, options });
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { fetch, calls };
}

test("asks for one page with an honest client name", async () => {
  const { fetch, calls } = fakeFetch([new Response("page")]);
  assert.equal(await fetchChartPage("GN0100", { fetch, wait: async () => {} }), "page");
  assert.equal(calls[0].url, "https://www.melon.com/chart/day/index.htm?classCd=GN0100");
  assert.equal(calls[0].options.headers["User-Agent"], "chart-job/1.0");
  assert.ok(calls[0].options.signal);
});

test("tries once more after a network error or a server error, with a pause", async () => {
  for (const first of [new TypeError("fetch failed"), new Response("", { status: 503 })]) {
    const pauses = [];
    const { fetch, calls } = fakeFetch([first, new Response("page")]);
    assert.equal(await fetchChartPage("DM0000", { fetch, wait: async (ms) => pauses.push(ms) }), "page");
    assert.equal(calls.length, 2);
    assert.deepEqual(pauses, [3000]);
  }
});

test("gives up after two failures, and at once when refused", async () => {
  const wait = async () => {};
  const twice = fakeFetch([new TypeError("fetch failed"), new TypeError("fetch failed")]);
  await assert.rejects(fetchChartPage("DM0000", { fetch: twice.fetch, wait }), /no answer/);

  const blocked = fakeFetch([new Response("", { status: 403 })]);
  await assert.rejects(fetchChartPage("DM0000", { fetch: blocked.fetch, wait }), /status 403/);
  assert.equal(blocked.calls.length, 1);
});
