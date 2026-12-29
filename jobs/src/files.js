import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

/** Reads a JSON file. Returns `missing` when there is no such file, and throws when it is damaged. */
export async function readJson(file, missing = null) {
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return missing;
    throw error;
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${path.basename(file)} is damaged`);
  }
}

/** Writes a JSON file under a temporary name first, so a stopped run leaves no half file. */
export async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 1)}\n`);
  await rename(temporary, file);
}

/** Whether a value read from a file is an object with named parts, not a list or null. */
export function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
