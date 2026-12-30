import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import genres from "../../frontend/src/data/genres.json" with { type: "json" };
import { runJob } from "../src/run.js";
import { samplePage, sampleSongs } from "./samplePage.js";

const KEY = "test-key-not-real";
const NOW = "2026-12-29T05:17:00.000Z"; // 14:17 on 29 December in Seoul
const CODES = genres.map(({ code }) => code);

const folders = [];
after(() => Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true }))));

async function newFolder() {
  const folder = await mkdtemp(path.join(tmpdir(), "chart-job-"));
  folders.push(folder);
  return folder;
}

/** A chart page that differs from every other genre's in its last song. */
function genrePage(code, date, songs = sampleSongs(100)) {
  return samplePage([...songs.slice(0, -1), { ...songs.at(-1), songNumber: `9${CODES.indexOf(code)}` }], date);
}

/** A pretend internet: Melon pages by genre code, YouTube and Apple. */
function pretendWeb({ pages = {}, date = "2026.12.28", youtube, apple } = {}) {
  const melon = [];
  const other = [];
  const events = [];
  async function fetch(address, options) {
    const url = new URL(address);
    if (url.hostname.endsWith("melon.com")) {
      const code = CODES.find((entry) => address.includes(entry));
      melon.push(code);
      events.push(code);
      const page = pages[code] ?? genrePage(code, date);
      return typeof page === "function" ? page() : new Response(page);
    }
    other.push({ address, options });
    if (url.hostname === "www.googleapis.com") {
      if (youtube) return youtube(url);
      if (url.pathname.endsWith("/videos")) {
        const items = url.searchParams.get("id").split(",").map((id) => ({ id }));
        return Response.json({ items, pageInfo: { totalResults: items.length } });
      }
      const snippet = { title: url.searchParams.get("q"), channelTitle: "The Tin Kites" };
      return Response.json({ items: [{ id: { videoId: "video000001" }, snippet }] });
    }
    if (url.hostname === "itunes.apple.com") return apple ? apple(url) : Response.json({ results: [] });
    throw new Error(`Unexpected address ${url.hostname}`);
  }
  return { fetch, melon, other, events };
}

async function run(web, { dataFolder, ...options } = {}) {
  const folder = dataFolder ?? (await newFolder());
  const result = await runJob({
    dataFolder: folder,
    mode: "scheduled",
    key: KEY,
    fetch: web.fetch,
    now: () => new Date(NOW),
    wait: async (ms) => web.events.push(ms),
    ...options,
  });
  const chart = async (code) => JSON.parse(await readFile(path.join(folder, "charts", `${code}.json`), "utf8"));
  return { ...result, folder, chart };
}

async function keepChart(folder, code, chartDate, songs = []) {
  await mkdir(path.join(folder, "charts"), { recursive: true });
  const chart = { version: 1, genre: code, chartDate, fetchedAt: NOW, songs };
  await writeFile(path.join(folder, "charts", `${code}.json`), JSON.stringify(chart));
}

test("writes one chart file for each of the 15 genres, one page at a time", async () => {
  const web = pretendWeb();
  const { changed, failedGenres, problems, folder, chart } = await run(web);

  assert.equal(CODES.length, 15);
  assert.deepEqual(web.melon, CODES);
  assert.deepEqual((await readdir(path.join(folder, "charts"))).sort(), CODES.map((code) => `${code}.json`).sort());
  assert.deepEqual({ changed, failedGenres, problems }, { changed: true, failedGenres: [], problems: [] });

  const { songs, ...rest } = await chart(CODES[1]);
  assert.deepEqual(rest, { version: 1, genre: CODES[1], chartDate: "2026-12-28", fetchedAt: NOW });
  assert.deepEqual(songs.map((song) => song.rank), Array.from({ length: 100 }, (_, index) => index + 1));
  assert.equal(songs[0].youtubeId, "video000001");

  const firstPages = web.events.slice(0, web.events.lastIndexOf(CODES.at(-1)) + 1);
  assert.deepEqual(firstPages, CODES.flatMap((code, index) => (index ? [3_000, code] : [code])));
});

test("adds second titles to the chart file", async () => {
  const songs = sampleSongs(100);
  songs[0] = { ...songs[0], title: "봄날의 약속" };
  songs[1] = { ...songs[1], title: "Neon Tide" };
  const { chart } = await run(pretendWeb({ pages: { [CODES[0]]: samplePage(songs, "2026.12.28") } }));
  const written = (await chart(CODES[0])).songs;
  assert.equal(written[0].secondTitle, "Bomnarui yaksok");
  assert.equal("secondTitle" in written[1], false);
});

test("publishes the other charts when some fail, and names the failed ones", async () => {
  const dataFolder = await newFolder();
  await keepChart(dataFolder, CODES[2], "2026-12-27");
  const web = pretendWeb({
    pages: { [CODES[2]]: samplePage(sampleSongs(40), "2026.12.28"), [CODES[4]]: () => new Response("", { status: 404 }) },
  });
  const { changed, failedGenres, problems, chart, folder } = await run(web, { dataFolder });

  assert.equal(changed, true);
  assert.deepEqual(failedGenres, [CODES[2], CODES[4]]);
  assert.ok(problems.some(({ message, fails }) => fails && message.includes(CODES[4]) && message.includes("404")));
  assert.equal((await chart(CODES[2])).chartDate, "2026-12-27");
  assert.equal((await readdir(path.join(folder, "charts"))).length, 14);
});

test("at 14:17 in Seoul a scheduled run fetches only charts older than yesterday", async () => {
  const dataFolder = await newFolder();
  for (const code of CODES) await keepChart(dataFolder, code, "2026-12-28");
  await keepChart(dataFolder, CODES[3], "2026-12-27");
  await keepChart(dataFolder, CODES[5], "2026-12-29");

  const web = pretendWeb();
  await run(web, { dataFolder });
  assert.deepEqual(web.melon, [CODES[3]]);

  const again = pretendWeb();
  const { changed, problems } = await run(again, { dataFolder });
  assert.equal(changed, false);
  assert.deepEqual(problems, []);
  assert.equal(again.melon.length + again.other.length, 0);
});

test("damaged link corrections fail with current charts and write nothing", async () => {
  const dataFolder = await newFolder();
  for (const code of CODES) await keepChart(dataFolder, code, "2026-12-28");
  const linkCorrectionsFile = path.join(dataFolder, "links.json");
  await writeFile(linkCorrectionsFile, "{");
  const web = pretendWeb();
  const { changed, problems } = await run(web, { dataFolder, linkCorrectionsFile });
  assert.deepEqual(problems, [{ message: "The stored link corrections are damaged", fails: true }]);
  assert.equal(changed, false);
  assert.equal(web.melon.length + web.other.length, 0);
  assert.deepEqual((await readdir(dataFolder)).sort(), ["charts", "links.json"]);
});

test("a manual run fetches all 15 charts", async () => {
  const dataFolder = await newFolder();
  for (const code of CODES) await keepChart(dataFolder, code, "2026-12-29");
  const web = pretendWeb({ date: "2026.12.29" });
  await run(web, { dataFolder, mode: "manual" });
  assert.deepEqual(web.melon, CODES);
});

test("only the last try reports charts that are still not current", async () => {
  const dataFolder = await newFolder();
  for (const code of CODES) await keepChart(dataFolder, code, "2026-12-28");
  await keepChart(dataFolder, CODES[3], "2026-12-26");
  const web = () => pretendWeb({ date: "2026.12.27" });

  const first = await run(web(), { dataFolder });
  assert.deepEqual(first.failedGenres, []);
  assert.equal((await first.chart(CODES[3])).chartDate, "2026-12-27");

  const last = await run(web(), { dataFolder, lastTry: true });
  assert.deepEqual(last.failedGenres, [CODES[3]]);
  assert.ok(last.problems.every(({ fails }) => fails));
});

test("the last try is content once a late chart arrives", async () => {
  const dataFolder = await newFolder();
  for (const code of CODES) await keepChart(dataFolder, code, "2026-12-27");
  const { failedGenres } = await run(pretendWeb(), { dataFolder, lastTry: true });
  assert.deepEqual(failedGenres, []);
});

test("never replaces a chart with an older one", async () => {
  const dataFolder = await newFolder();
  for (const code of CODES) await keepChart(dataFolder, code, "2026-12-27");
  const { changed, failedGenres, chart } = await run(pretendWeb({ date: "2026.12.26" }), { dataFolder });
  assert.equal(changed, false);
  assert.deepEqual(failedGenres, CODES);
  assert.equal((await chart(CODES[0])).chartDate, "2026-12-27");
});

for (const [time, lastTry] of [["03:50", false], ["03:50", true], ["13:59", true]]) {
  test(`at ${time} in Seoul the job keeps charts from two days ago (lastTry=${lastTry})`, async () => {
    const dataFolder = await newFolder();
    for (const code of CODES) await keepChart(dataFolder, code, "2026-12-28");
    const web = pretendWeb();
    const now = () => new Date(`2026-12-30T${time}:00+09:00`);
    const { changed, failedGenres, problems } = await run(web, { dataFolder, now, lastTry });

    assert.deepEqual(failedGenres, []);
    assert.deepEqual(problems, []);
    assert.equal(changed, false);
    assert.equal(web.melon.length + web.other.length, 0);
  });
}

for (const time of ["14:00", "14:17", "20:17"]) {
  test(`at ${time} in Seoul the job fetches charts from two days ago`, async () => {
    const dataFolder = await newFolder();
    for (const code of CODES) await keepChart(dataFolder, code, "2026-12-28");
    const web = pretendWeb();
    const now = () => new Date(`2026-12-30T${time}:00+09:00`);
    const lastTry = time === "20:17";
    const { failedGenres, problems } = await run(web, { dataFolder, now, lastTry });

    assert.deepEqual(web.melon, CODES);
    assert.deepEqual(failedGenres, lastTry ? CODES : []);
    const stale = CODES.map((code) => ({ message: `Chart ${code} failed: still not current`, fails: true }));
    assert.deepEqual(problems, lastTry ? stale : []);
  });
}

test("a genre told to fail keeps its file and is never asked for", async () => {
  const dataFolder = await newFolder();
  await keepChart(dataFolder, CODES[1], "2026-12-27");
  const web = pretendWeb();
  const { changed, failedGenres, chart } = await run(web, { dataFolder, mode: "manual", forcedGenre: CODES[1] });
  assert.equal(changed, true);
  assert.deepEqual(failedGenres, [CODES[1]]);
  assert.equal(web.melon.includes(CODES[1]), false);
  assert.equal(web.melon.length, 14);
  assert.equal((await chart(CODES[1])).chartDate, "2026-12-27");
});

test("refuses to start with an unknown genre to fail", async () => {
  const web = pretendWeb();
  await assert.rejects(run(web, { forcedGenre: "GN9999" }), /not in the genre list/);
  assert.equal(web.melon.length, 0);
});

test("writes no state when every chart fails", async () => {
  const down = Object.fromEntries(CODES.map((code) => [code, () => new Response("", { status: 403 })]));
  const web = pretendWeb({ pages: down });
  const { changed, failedGenres, folder } = await run(web);
  assert.equal(changed, false);
  assert.deepEqual(failedGenres, CODES);
  assert.equal(web.other.length, 0);
  assert.deepEqual(await readdir(folder), []);
});

test("still publishes charts when YouTube and Apple are down", async () => {
  const songs = sampleSongs(100);
  songs[0] = { ...songs[0], title: "봄날의 약속" };
  const pages = Object.fromEntries(CODES.map((code) => [code, genrePage(code, "2026.12.28", songs)]));
  const down = () => new Response("", { status: 503 });
  const { changed, failedGenres, problems, chart } = await run(pretendWeb({ pages, youtube: down, apple: down }));
  assert.equal(changed, true);
  assert.deepEqual(failedGenres, []);
  assert.ok(problems.every(({ fails }) => !fails));
  assert.equal((await chart(CODES[0])).songs[0].secondTitle, "Bomnarui yaksok");
});

async function runWithStores({ links, titles, corrections, linkCorrections, apple, youtube }) {
  const dataFolder = await newFolder();
  const correctionsFile = path.join(dataFolder, "corrections.json");
  await mkdir(path.join(dataFolder, "state"));
  if (links) await writeFile(path.join(dataFolder, "state", "links.json"), links);
  if (titles) await writeFile(path.join(dataFolder, "state", "titles.json"), titles);
  const linkCorrectionsFile = path.join(dataFolder, "link-corrections.json");
  if (linkCorrections) await writeFile(linkCorrectionsFile, linkCorrections);
  if (corrections) await writeFile(correctionsFile, corrections);
  const songs = sampleSongs(100);
  songs[0] = { ...songs[0], songNumber: "71", title: "봄날의 약속" };
  songs[1] = { ...songs[1], songNumber: "72", title: "하늘 아래" };
  const web = pretendWeb({ apple, youtube, pages: { [CODES[0]]: samplePage(songs, "2026.12.28") } });
  const result = await run(web, { dataFolder, correctionsFile, linkCorrectionsFile });
  const written = (await result.chart(CODES[0])).songs;
  const stored = (name) => readFile(path.join(dataFolder, "state", name), "utf8");
  return { ...result, web, written, stored, linkCorrectionsFile, seconds: written.slice(0, 2).map((song) => song.secondTitle) };
}

const storedTitles = JSON.stringify({ 71: { apple: "Spring Promise", checkedAt: NOW }, 72: { apple: "Under", checkedAt: NOW } });

// Without a whole number, the daily limit would stop working.
const badCounts = ["", ',"count":null', ',"count":"12"', ',"count":1.5', ',"count":-90'].map(
  (count) => `{"searches":{"day":"2026-12-28"${count}},"songs":{}}`,
);

test("damaged stored links fail the run, stay as they are and do not stop the charts", async () => {
  const others = ['{"searches":null,"songs":{}}', '{"searches":{"count":5},"songs":{}}', '{"searches":{"day":"","count":0},"songs":[]}'];
  for (const links of ["{", "{}", "null", ...others, ...badCounts]) {
    const { changed, problems, stored } = await runWithStores({ links });
    assert.equal(changed, true);
    assert.deepEqual(problems, [{ message: "The stored links are damaged", fails: true }]);
    assert.equal(await stored("links.json"), links);
  }
});

test("damaged corrections fail the run, and the stored titles are still used", async () => {
  for (const corrections of ['{"71":"Fixed",}', "null", "[]"]) {
    const { problems, seconds } = await runWithStores({ corrections, titles: storedTitles });
    assert.deepEqual(problems, [{ message: "The stored title corrections are damaged", fails: true }]);
    assert.deepEqual(seconds, ["Spring Promise", "Under"]);
  }
});

test("damaged stored titles fail the run, stay as they are, and the corrections are still used", async () => {
  const { problems, seconds, stored } = await runWithStores({ corrections: '{"71":"Fixed"}', titles: "null" });
  assert.deepEqual(problems, [{ message: "The stored titles are damaged", fails: true }]);
  assert.equal(seconds[0], "Fixed");
  assert.match(seconds[1], /^Haneul/);
  assert.equal(await stored("titles.json"), "null");
});

test("fetches a damaged chart again", async () => {
  const dataFolder = await newFolder();
  for (const code of CODES) await keepChart(dataFolder, code, "2026-12-28");
  await writeFile(path.join(dataFolder, "charts", `${CODES[6]}.json`), "{");
  const { failedGenres, chart } = await run(pretendWeb(), { dataFolder });
  assert.deepEqual(failedGenres, []);
  assert.equal((await chart(CODES[6])).songs.length, 100);
});

test("a kept chart with an empty song is fetched again and stops nothing", async () => {
  for (const song of [null, {}]) {
    const dataFolder = await newFolder();
    for (const code of CODES) await keepChart(dataFolder, code, "2026-12-28");
    await keepChart(dataFolder, CODES[6], "2026-12-28", [{ songNumber: "77" }, song]);
    await keepChart(dataFolder, CODES[7], "2026-12-27");
    const web = pretendWeb();
    const { problems, chart } = await run(web, { dataFolder });
    assert.deepEqual(web.melon, [CODES[6], CODES[7]]);
    assert.deepEqual(problems, [{ message: `Kept chart: ${CODES[6]}.json is damaged`, fails: false }]);
    for (const code of web.melon) assert.equal((await chart(code)).songs.length, 100);
  }
});

test("a damaged kept chart that cannot be fetched again does not stop the others", async () => {
  for (const text of ['""', "0", "{}", '{"songs":[null]}']) {
    const dataFolder = await newFolder();
    await keepChart(dataFolder, CODES[6], "2026-12-27");
    await writeFile(path.join(dataFolder, "charts", `${CODES[6]}.json`), text);
    const down = { [CODES[6]]: () => new Response("", { status: 404 }) };
    const { changed, failedGenres } = await run(pretendWeb({ pages: down }), { dataFolder });
    assert.equal(changed, true);
    assert.deepEqual(failedGenres, [CODES[6]]);
  }
});

test("refuses genres that got the same songs, and publishes the others", async () => {
  const dataFolder = await newFolder();
  await keepChart(dataFolder, CODES[4], "2026-12-27");
  const same = samplePage(sampleSongs(100), "2026.12.28");
  const { failedGenres, problems, chart, folder } = await run(pretendWeb({ pages: { [CODES[2]]: same, [CODES[4]]: same } }), { dataFolder });
  assert.deepEqual(failedGenres, [CODES[2], CODES[4]]);
  assert.deepEqual(problems[0], { message: `Chart ${CODES[2]} failed: same songs as another genre`, fails: true });
  assert.equal((await chart(CODES[4])).chartDate, "2026-12-27");
  assert.equal((await readdir(path.join(folder, "charts"))).length, 14);
});

test("publishes nothing when Melon answers every genre with one page", async () => {
  const same = samplePage(sampleSongs(100), "2026.12.28");
  const { changed, failedGenres } = await run(pretendWeb({ pages: Object.fromEntries(CODES.map((code) => [code, same])) }));
  assert.equal(changed, false);
  assert.deepEqual(failedGenres, CODES);
});

test("looks for links in every accepted chart", async () => {
  const dataFolder = await newFolder();
  const known = sampleSongs(99).map(({ songNumber }) => [songNumber, { youtubeId: "video000077", checkedAt: NOW }]);
  await mkdir(path.join(dataFolder, "state"));
  const state = { searches: { day: "", count: 0 }, songs: Object.fromEntries(known) };
  await writeFile(path.join(dataFolder, "state", "links.json"), JSON.stringify(state));
  const { chart } = await run(pretendWeb(), { dataFolder });
  for (const code of CODES) assert.equal((await chart(code)).songs.at(-1).youtubeId, "video000001", code);
});

test("a bad entry in a stored file fails the run and does not stop the charts", async () => {
  const links = '{"searches":{"day":"","count":0},"songs":{"71":null}}';
  const cases = [
    [{ links }, "Links stopped: unexpected TypeError"],
    [{ titles: '{"99":null}' }, "Titles stopped: unexpected TypeError"],
  ];
  for (const [stores, message] of cases) {
    const { changed, problems } = await runWithStores(stores);
    assert.equal(changed, true);
    assert.deepEqual(problems, [{ message, fails: true }]);
  }
});

test("keeps the links of songs that are only in a kept chart", async () => {
  const dataFolder = await newFolder();
  for (const code of CODES) await keepChart(dataFolder, code, "2026-12-28");
  await keepChart(dataFolder, CODES[0], "2026-12-28", [{ songNumber: "77" }]);
  await keepChart(dataFolder, CODES[1], "2026-12-27");
  const old = { youtubeId: "video000077", checkedAt: "2026-10-01T00:00:00.000Z" };
  const state = { searches: { day: "", count: 0 }, songs: { 77: old, 78: old } };
  await mkdir(path.join(dataFolder, "state"));
  await writeFile(path.join(dataFolder, "state", "links.json"), JSON.stringify(state));

  await run(pretendWeb(), { dataFolder });
  const { songs } = JSON.parse(await readFile(path.join(dataFolder, "state", "links.json"), "utf8"));
  assert.equal(songs["77"].youtubeId, "video000077");
  assert.equal("78" in songs, false);
});

test("stops filling after 70 minutes and still writes every chart", async () => {
  let time = Date.parse(NOW);
  const web = pretendWeb({
    youtube: () => {
      time += 36 * 60_000;
      return Response.json({ items: [] });
    },
  });
  const { failedGenres, folder } = await run(web, { now: () => new Date(time) });
  assert.equal(web.other.length, 2);
  assert.deepEqual(failedGenres, []);
  assert.equal((await readdir(path.join(folder, "charts"))).length, 15);
});

test("the key appears in no file, address or problem, even when YouTube repeats it", async () => {
  const youtube = () => Response.json({ error: { message: `Bad key ${KEY}`, errors: [{ reason: KEY }] } }, { status: 403 });
  for (const web of [pretendWeb(), pretendWeb({ youtube })]) {
    const { folder, ...result } = await run(web);
    const files = await readdir(folder, { recursive: true, withFileTypes: true });
    const texts = files.filter((file) => file.isFile()).map((file) => readFile(path.join(file.parentPath, file.name), "utf8"));
    assert.ok(texts.length >= 16);
    const everything = [...(await Promise.all(texts)), JSON.stringify(result.problems), ...web.other.map(({ address }) => address)];
    assert.equal(everything.join("\n").includes(KEY), false);
    assert.ok(web.other.some(({ options }) => options.headers?.["X-Goog-Api-Key"] === KEY));
  }
});

/** Runs the real command with every web request answered by a stand-in and without its pauses. */
async function command(env, answer) {
  const folder = await newFolder();
  // Only one chart is due in a scheduled run.
  for (const code of CODES) if (code !== CODES[8]) await keepChart(folder, code, "2999-01-01");
  const standIn = path.join(folder, "stand-in.mjs");
  await writeFile(
    standIn,
    `import { syncBuiltinESMExports } from "node:module";
     import timers from "node:timers/promises";
     timers.setTimeout = async () => {};
     syncBuiltinESMExports();
     globalThis.fetch = async (address, options) => { ${answer} };`,
  );
  const output = path.join(folder, "output.txt");
  const result = spawnSync(
    process.execPath,
    ["--import", new URL(`file:///${standIn.replaceAll("\\", "/").replace(/^\//, "")}`).href, fileURLToPath(new URL("../src/cli.js", import.meta.url))],
    { encoding: "utf8", env: { PATH: process.env.PATH, CHART_DATA_FOLDER: folder, CHART_MODE: "scheduled", GITHUB_OUTPUT: output, YOUTUBE_API_KEY: KEY, ...env } },
  );
  return { ...result, folder, printed: result.stdout + result.stderr, output: await readFile(output, "utf8").catch(() => "") };
}

test("the command ends as failed, names the genres and prints no key", async () => {
  const { status, printed, output } = await command({}, `return new Response("", { status: 403 });`);
  assert.equal(status, 1);
  assert.match(printed, new RegExp(`Failed genres: ${CODES[8]}\\s`));
  assert.equal(output, "changed=false\n");
  assert.equal(printed.includes(KEY), false);
});

test("the command passes the key, reports problems and tells GitHub that charts changed", async () => {
  const page = JSON.stringify(samplePage(sampleSongs(100), "2999.01.01"));
  const today = `new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date()).replaceAll("-", ".")`;
  const { status, printed, output } = await command(
    { YOUTUBE_API_KEY: ` ${KEY}\n` },
    `if (String(address).includes("melon")) return new Response(${page}.replace("2999.01.01", ${today}));
     const key = options.headers?.["X-Goog-Api-Key"];
     return Response.json({ error: { message: key, errors: [{ reason: key === ${JSON.stringify(KEY)} ? "quotaExceeded" : "wrongKey" }] } }, { status: 403 });`,
  );
  assert.equal(status, 0, printed);
  assert.match(printed, /::warning::YouTube limit: status 403 quotaExceeded/);
  assert.equal(output, "changed=true\n");
  assert.equal(printed.includes(KEY), false);
});

const REFUSE = `return new Response("", { status: 403 });`;
const failedIn = (printed) => printed.match(/Failed genres: (.*)/)?.[1].trim().split(", ");

test("the command fetches every chart unless its mode is scheduled", async () => {
  assert.deepEqual(failedIn((await command({ CHART_MODE: "manual" }, REFUSE)).printed), CODES);
  assert.deepEqual(failedIn((await command({ CHART_MODE: "scheduled" }, REFUSE)).printed), [CODES[8]]);
});

test("the command treats the named genre as failed without asking for it", async () => {
  const { status, printed } = await command({ FAIL_GENRE: CODES[8] }, REFUSE);
  assert.equal(status, 1);
  assert.match(printed, new RegExp(`::error::Chart ${CODES[8]} failed: asked to fail`));
});

test("the command reports a chart that is still old only on the last try", async () => {
  const page = JSON.stringify(samplePage(sampleSongs(100), "2020.01.01"));
  const answer = `return String(address).includes("melon") ? new Response(${page}) : Response.json({ items: [] });`;
  const early = await command({ LAST_TRY: "false" }, answer);
  assert.equal(early.status, 0, early.printed);
  const last = await command({ LAST_TRY: "true" }, answer);
  assert.equal(last.status, 1);
  assert.match(last.printed, new RegExp(`Chart ${CODES[8]} failed: still not current`));
});

test("uses a newly found Apple title on the first YouTube search, and either service can fail", async () => {
  const apple = () => Response.json({ results: [{ trackName: "Spring Promise", artistName: "The Tin Kites" }] });
  const youtube = () => Response.json({ items: [{
    id: { videoId: "video000099" }, snippet: { title: "Spring Promise", channelTitle: "The Tin Kites - Topic" },
  }] });
  const down = () => new Response("", { status: 503 });
  const both = await runWithStores({ apple, youtube });
  assert.equal(both.written[0].youtubeId, "video000099");
  assert.equal(both.written[0].secondTitle, "Spring Promise");
  assert.equal((await runWithStores({ apple: down })).written[0].youtubeId, "video000001");
  assert.equal((await runWithStores({ apple, youtube: down })).written[0].secondTitle, "Spring Promise");
});

const oldLinks = JSON.stringify({
  searches: { day: "", count: 0 },
  songs: { 71: { youtubeId: "video000071", checkedAt: "2026-10-01" }, 72: { youtubeId: "video000072", checkedAt: NOW } },
});

test("corrections override old answers without checking or searching, removal restores searches", async () => {
  const first = await runWithStores({ links: oldLinks, linkCorrections: '{"71":"video000088","72":""}' });
  assert.deepEqual(first.problems, []);
  assert.equal(first.written[0].youtubeId, "video000088");
  assert.equal("youtubeId" in first.written[1], false);
  const calls = first.web.other.map(({ address }) => new URL(address)).filter((url) => url.hostname === "www.googleapis.com");
  assert.equal(calls.length, 90);
  assert.ok(calls.every((url) => url.pathname.endsWith("/search") && url.searchParams.get("q").startsWith("Paper")));
  const { songs } = JSON.parse(await first.stored("links.json"));
  assert.equal("71" in songs || "72" in songs, false);

  await writeFile(first.linkCorrectionsFile, "{}");
  first.web.other.length = 0;
  const next = await run(first.web, {
    dataFolder: first.folder, mode: "manual", linkCorrectionsFile: first.linkCorrectionsFile,
    now: () => new Date("2026-12-30T05:17:00Z"),
  });
  const chart = await next.chart(CODES[0]);
  assert.deepEqual(chart.songs.slice(0, 2).map((song) => song.youtubeId), ["video000001", "video000001"]);
});

test("damaged link corrections fail the run without spending quota or losing known links", async () => {
  for (const linkCorrections of ["{", "[]", '{"71":"short"}', '{"71":12345678901}', '{"oops":""}']) {
    const result = await runWithStores({ links: oldLinks, linkCorrections });
    assert.deepEqual(result.problems, [{ message: "The stored link corrections are damaged", fails: true }]);
    assert.equal(result.written[0].youtubeId, "video000071");
    assert.equal(await result.stored("links.json"), oldLinks);
    assert.ok(result.web.other.every(({ address }) => !address.includes("googleapis")));
  }
});

test("damaged Apple storage only removes missing IDs and skips searches", async () => {
  const state = JSON.parse(oldLinks);
  state.songs[72].checkedAt = state.songs[71].checkedAt;
  const items = [{ id: "video000071" }];
  const youtube = () => Response.json({ items, pageInfo: { totalResults: 1 } });
  const result = await runWithStores({ titles: "{", links: JSON.stringify(state), youtube });
  assert.deepEqual(result.problems, [{ message: "The stored titles are damaged", fails: true }]);
  assert.equal(result.web.other.length, 1);
  assert.equal(result.written[0].youtubeId, "video000071");
  assert.equal("youtubeId" in result.written[1], false);
  state.songs[71].checkedAt = NOW;
  delete state.songs[72];
  assert.deepEqual(JSON.parse(await result.stored("links.json")), state);
});

test("title filling stops at 60 minutes and leaves links until minute 70", async () => {
  let time = Date.parse(NOW);
  const songs = sampleSongs();
  for (const song of songs.slice(0, 3)) song.title = "별빛";
  const web = pretendWeb({
    pages: { [CODES[0]]: samplePage(songs, "2026.12.28") },
    apple: () => {
      time += 30 * 60_000;
      return Response.json({ results: [] });
    },
    youtube: () => {
      time += 5 * 60_000;
      return Response.json({ items: [] });
    },
  });
  await run(web, { now: () => new Date(time) });
  assert.deepEqual(web.other.map(({ address }) => new URL(address).hostname),
    ["itunes.apple.com", "itunes.apple.com", "www.googleapis.com", "www.googleapis.com"]);
});

test("valid link corrections survive damaged link storage", async () => {
  const result = await runWithStores({ links: "{", linkCorrections: '{"71":"video000088","72":""}' });
  assert.equal(result.written[0].youtubeId, "video000088");
  assert.equal("youtubeId" in result.written[1], false);
  assert.deepEqual(result.problems, [{ message: "The stored links are damaged", fails: true }]);
});
