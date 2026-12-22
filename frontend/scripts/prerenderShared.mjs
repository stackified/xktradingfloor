// Shared by the prerender scripts.
import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATUS_DIR = path.resolve(__dirname, "../.prerender-status");

// Chrome flags for the build-time snapshot browser.
//
// The snapshot page is served from http://localhost and reads the live API.
// The API's CORS allow-list (backend/middleware/corsOrigins.js) does not and
// must not contain localhost in production, so a normal browser would block
// those reads. This Chrome is started by the build, loads only our own bundle
// and our own API (trackers and third parties are aborted by the scripts),
// and is closed when the script ends, so it runs with the same-origin check
// off instead of the API being opened to localhost for everyone.
export const SNAPSHOT_BROWSER_ARGS = ["--no-sandbox", "--disable-setuid-sandbox", "--disable-web-security"];

// A snapshot run is good when the API answered and at least this share of
// its pages were written.
export const MIN_SHARE = 0.8;

// Records how a prerender script ended. The deploy workflow reads it and
// stops before it syncs (rsync --delete) when a run failed: a build that
// lost its snapshots must not delete the ones on the live server.
export async function writePrerenderStatus(name, { apiOk, written, total, note = "" }) {
  const ok = Boolean(apiOk) && (total === 0 || written / total >= MIN_SHARE);
  await mkdir(STATUS_DIR, { recursive: true });
  await writeFile(
    path.join(STATUS_DIR, `${name}.json`),
    JSON.stringify({ name, ok, apiOk: Boolean(apiOk), written, total, note, at: new Date().toISOString() }, null, 2),
    "utf8"
  );
  return ok;
}

export async function readPrerenderStatus(name) {
  try {
    return JSON.parse(await readFile(path.join(STATUS_DIR, `${name}.json`), "utf8"));
  } catch {
    return null;
  }
}
