import { appendFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";

import { runJob } from "./run.js";

const { CHART_DATA_FOLDER, CHART_MODE, FAIL_GENRE, LAST_TRY, YOUTUBE_API_KEY, GITHUB_OUTPUT } = process.env;

const { changed, failedGenres, problems } = await runJob({
  dataFolder: path.resolve(CHART_DATA_FOLDER || "data"),
  mode: CHART_MODE === "scheduled" ? "scheduled" : "manual",
  forcedGenre: FAIL_GENRE,
  lastTry: LAST_TRY === "true",
  key: YOUTUBE_API_KEY?.trim(),
  fetch,
  now: () => new Date(),
  wait,
});

// GitHub shows lines that start this way on the page of the run.
for (const { message, fails } of problems) console.log(`::${fails ? "error" : "warning"}::${message}`);
if (failedGenres.length) console.log(`Failed genres: ${failedGenres.join(", ")}`);
console.log(changed ? "Charts were written." : "No chart was written.");

if (GITHUB_OUTPUT) await appendFile(GITHUB_OUTPUT, `changed=${changed}\n`);
if (problems.some(({ fails }) => fails)) process.exitCode = 1;
