import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { readJson, writeJson } from "../src/files.js";

async function folder(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "chart-job-"));
  t.after(() => rm(dir, { recursive: true }));
  return dir;
}

test("writes a file into a new folder, replaces it and leaves no temporary file", async (t) => {
  const file = path.join(await folder(t), "charts", "DM0000.json");
  await writeJson(file, { title: "하늘" });
  await writeJson(file, { title: "바다" });
  assert.deepEqual(await readJson(file), { title: "바다" });
  assert.deepEqual(await readdir(path.dirname(file)), ["DM0000.json"]);
});

test("keeps the old file when the new one cannot be written", async (t) => {
  const file = path.join(await folder(t), "links.json");
  await writeJson(file, { kept: true });
  // A folder in the way of the temporary file makes the write fail.
  await mkdir(`${file}.tmp`);
  await assert.rejects(writeJson(file, { kept: false }));
  assert.deepEqual(await readJson(file), { kept: true });
});

test("tells a missing file from a damaged one", async (t) => {
  const file = path.join(await folder(t), "titles.json");
  assert.deepEqual(await readJson(file, {}), {});
  await writeFile(file, '{"half":');
  await assert.rejects(readJson(file, {}), /titles\.json is damaged/);
});
