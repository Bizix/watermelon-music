import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { sameArtist } from "../src/artistMatch.js";
import { createApple, secondTitle, updateTitles } from "../src/titles.js";

const NOON = "2026-12-28T20:00:00.000Z";
const daysBefore = (days) => new Date(Date.parse(NOON) - days * 86_400_000).toISOString();
const second = (title, { corrections = {}, apple } = {}) =>
  secondTitle({ songNumber: "7", title }, { corrections, apple });

const titles = [
  ["Neon Tide", undefined],
  ["GLASS HEART (feat. 하늘)", undefined],
  ["GLASS HEART feat. 하늘", undefined],
  ["GLASS HEART (feat. 하늘 (Haneul))", undefined],
  ["GLASS HEART (유리 심장)", undefined],
  ["봄날의 약속 (Promise of Spring)", undefined],
  ["봄날의 약속 (Promise of Spring) (Prod. 하늘)", undefined],
  ["夢の海 / Yume no Umi", undefined],
  ["夢の海", undefined],
  ["봄날의 약속", "Bomnarui yaksok"],
  ["봄날의 약속 (Inst.)", "Bomnarui yaksok"],
  ["봄날의 약속 Part.2", "Bomnarui yaksok"],
  ["봄날의 약속 (Acoustic Ver.)", "Bomnarui yaksok"],
  ["봄날의 약속 (With 하늘)", "Bomnarui yaksok"],
  ["봄날의 약속 (Prod. VALE)", "Bomnarui yaksok"],
  ["봄날의 약속 Remix (Feat. MINA, VALE)", "Bomnarui yaksok"],
  ["봄날의 약속 (드라마 '하늘' OST Part.3)", "Bomnarui yaksok"],
  ["봄날의 약속 (하늘 아래)", "Bomnarui yaksok"],
  ["봄날의 약속 (2025)", "Bomnarui yaksok"],
  ["(봄날)", "Bomnal"],
  ["봄날의 약속（Promise of Spring）", undefined],
  ["봄날의 약속 (Ver.2)", "Bomnarui yaksok"],
  ["봄날의 약속 (Remix 2024)", "Bomnarui yaksok"],
  ["봄날의 약속 (Remix feat. MINA)", "Bomnarui yaksok"],
  ["봄날의 약속 Ver.2", "Bomnarui yaksok"],
  ["봄날의 약속 - Remix", "Bomnarui yaksok"],
  ["봄날의 약속 with 하늘", "Bomnarui yaksok with haneul"],
  ["봄날 ㅋㅋ", "Bomnal kk"],
];

for (const [title, expected] of titles) {
  test(`second title of "${title}": ${expected ?? "none"}`, () => assert.equal(second(title), expected));
}

test("prefers a correction, then Apple's title, then the romanized one", () => {
  const options = { corrections: { 7: "Corrected" }, apple: "From Apple" };
  assert.equal(second("봄날의 약속", options), "Corrected");
  assert.equal(second("봄날의 약속", { apple: "From Apple" }), "From Apple");
  assert.equal(second("夢の海", { apple: "Sea of Dreams" }), "Sea of Dreams");
  assert.equal(second("Neon Tide", options), undefined);
});

test("an empty correction removes the second line", () => {
  assert.equal(second("봄날의 약속", { corrections: { 7: "" }, apple: "Wrong" }), undefined);
});

test("the corrections file is an object of texts", () => {
  const corrections = JSON.parse(readFileSync(new URL("../corrections/titles.json", import.meta.url), "utf8"));
  assert.equal(Array.isArray(corrections), false);
  for (const [songNumber, title] of Object.entries(corrections)) {
    assert.match(songNumber, /^[1-9]\d*$/);
    assert.equal(typeof title, "string");
  }
});

const artists = [
  ["Mina Vale", "MINA VALE", true, "the same Latin name"],
  ["하늘바다 (Skysea)", "Skysea", true, "the Latin name in Melon's brackets"],
  ["하늘바다, Mina Vale", "Mina Vale & Someone", true, "one artist of several"],
  ["아이유", "IU", true, "the app's name list"],
  ["한서린", "Han Seo Rin", true, "the strict sound"],
  ["한서린", "Han Seo-lin", true, "l for r"],
  ["강다온", "Gang Taon", true, "g for k and t for d"],
  ["백지솔", "Paek Chi Sol", true, "p for b and ch for j"],
  ["이도현", "Lee Do Hyun", true, "a usual surname spelling"],
  ["박새론", "Park Sae Ron", true, "a surname spelling with an extra r"],
  ["김동률", "Kim Dong Ryul", true, "syllables without sound changes"],
  ["강경민", "Kang Kyung Min", true, "sounds that meet"],
  ["투모로우바이투게더", "TOMORROW X TOGETHER", true, "a separator inside one name"],
  ["제니", "June", false, "a known name is never compared by sound"],
  ["한서린", "Kim Dong Ryul", false, "another name"],
  ["이유", "Io", false, "too few consonants to compare"],
  ["Mina Vale", "Mina Vale Tribute Band", false, "a longer name"],
  ["한서린", "한서린", false, "a Korean name from Apple proves nothing about the title"],
];

for (const [melon, apple, expected, reason] of artists) {
  test(`artist "${melon}" and "${apple}": ${expected ? "same" : "different"} (${reason})`, () =>
    assert.equal(sameArtist(melon, apple), expected));
}

const song = (number, title = "봄날의 약속", artist = "한서린") => ({ songNumber: String(number), title, artist });
const answer = (...results) => async () => Response.json({ results });
const result = (trackName, artistName = "Han Seo Rin") => ({ trackName, artistName });

test("takes the first Apple title that fits", async () => {
  const cases = [
    [[result("Spring Promise")], "Spring Promise"],
    [[result("Wrong", "Someone Else"), result("Spring Promise")], "Spring Promise"],
    [[result("봄날의 약속"), result("Spring Promise")], "Spring Promise"],
    [[result("Spring Promise (Inst.)"), result("Spring Promise - Live"), result("Spring Promise")], "Spring Promise"],
    [[result("Spring Promise (feat. Mina)")], "Spring Promise"],
    [[result("How to Live"), result("Spring Promise")], "How to Live"],
    [[result("Spring Promise (Inst.)")], null],
    [[result("Spring 봄날")], null],
    [[{ trackName: 5, artistName: "Han Seo Rin" }, {}], null],
    [[], null],
  ];
  for (const [results, expected] of cases) {
    const findTitle = createApple({ fetch: answer(...results), wait: async () => {} });
    assert.equal(await findTitle(song(1)), expected);
  }
});

test("a song that is a version may match one, without the note", async () => {
  for (const title of ["Spring Promise, Pt. 2", "Spring Promise - Live", "Spring Promise (Live)", "Spring Promise Remix"]) {
    const findTitle = createApple({ fetch: answer(result(title)), wait: async () => {} });
    assert.equal(await findTitle(song(1, "봄날의 약속 Part.2")), "Spring Promise");
  }
});

test("asks the US store without credits and waits 3.1 seconds between requests", async () => {
  const events = [];
  const findTitle = createApple({
    fetch: async (address) => {
      events.push(new URL(address));
      return Response.json({ results: [] });
    },
    wait: async (ms) => events.push(ms),
  });
  await findTitle(song(1, "봄날의 약속 (Feat. 하늘)"));
  await findTitle(song(2));
  await findTitle(song(3));

  assert.equal(events[0].origin + events[0].pathname, "https://itunes.apple.com/search");
  assert.equal(events[0].searchParams.get("country"), "US");
  assert.equal(events[0].searchParams.get("term"), "봄날의 약속 한서린");
  const pauses = events.filter((event) => typeof event === "number");
  assert.equal(pauses.length, 2);
  assert.ok(pauses.every((ms) => ms >= 3_000), "at most 20 a minute");
});

async function update({ state = {}, songs = [], findTitle, corrections = {}, alsoInUse = [], ...rest }) {
  const asked = [];
  const problems = await updateTitles({
    state,
    songs,
    inUse: new Set([...songs.map((entry) => entry.songNumber), ...alsoInUse]),
    corrections,
    findTitle: async (entry) => {
      asked.push(entry.songNumber);
      return findTitle(entry);
    },
    now: () => new Date(NOON),
    outOfTime: () => false,
    save: async () => {},
    ...rest,
  });
  return { state, asked, problems };
}

test("asks only about songs that need it, and stores both kinds of answer", async () => {
  const state = {
    2: { apple: "Known", checkedAt: daysBefore(200) },
    3: { checkedAt: daysBefore(29) },
    4: { checkedAt: daysBefore(30) },
  };
  const songs = [song(1), song(2), song(3), song(4), song(5, "Neon Tide"), song(6), song(1)];
  const { asked } = await update({
    state,
    songs,
    corrections: { 6: "Corrected" },
    findTitle: async ({ songNumber }) => (songNumber === "1" ? "Spring Promise" : null),
  });
  assert.deepEqual(asked, ["1", "4"]);
  assert.deepEqual(state["1"], { apple: "Spring Promise", checkedAt: NOON });
  assert.deepEqual(state["4"], { checkedAt: NOON });
});

test("stops after three failures in a row and stores nothing for them", async () => {
  const songs = [1, 2, 3, 4, 5].map((number) => song(number));
  const failing = async () => {
    throw new Error("status 503");
  };
  const { state, asked, problems } = await update({ songs, findTitle: failing });
  assert.deepEqual(asked, ["1", "2", "3"]);
  assert.deepEqual(state, {});
  assert.equal(problems.length, 1);
  assert.equal(problems[0].fails, false);
});

test("failures with an answer between them do not add up", async () => {
  const songs = [1, 2, 3, 4, 5, 6, 7].map((number) => song(number));
  const { asked, problems } = await update({
    songs,
    findTitle: async ({ songNumber }) => {
      if (songNumber % 3) throw new Error("no answer");
      return null;
    },
  });
  assert.equal(asked.length, 7);
  assert.deepEqual(problems, []);
});

test("counts a refusal or an unreadable answer from Apple as a failure", async () => {
  for (const response of [Response.json({ results: [] }, { status: 403 }), Response.json({ results: "" }), new Response("<html>")]) {
    const findTitle = createApple({ fetch: async () => response, wait: async () => {} });
    await assert.rejects(findTitle(song(1)));
  }
});

test("drops titles of songs in no chart 30 days after the last check", async () => {
  const old = { apple: "Old", checkedAt: daysBefore(30) };
  const state = { 1: { ...old }, 2: { ...old }, 3: { apple: "Newer", checkedAt: daysBefore(29) } };
  await update({ state, alsoInUse: ["2"], findTitle: async () => null });
  assert.deepEqual(Object.keys(state), ["2", "3"]);
});

test("stops asking when the run is out of time", async () => {
  const { asked } = await update({ songs: [song(1)], findTitle: async () => null, outOfTime: () => true });
  assert.deepEqual(asked, []);
});

test("Apple artist aliases keep trailing names but exclude bracket fragments", () => {
  assert.equal(sameArtist("(Q)Stone", "Q"), false);
  assert.equal(sameArtist("Tin(Fog)Kites", "Fog"), false);
  assert.equal(sameArtist("(Q)Stone", "QStone"), true);
  assert.equal(sameArtist("달빛단(T.K.)", "T.K."), true);
  assert.equal(sameArtist("달빛단 (Tin Kites)", "Tin Kites"), true);
});
