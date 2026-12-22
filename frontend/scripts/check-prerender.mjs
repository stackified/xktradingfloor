// Deploy guard: exits 1 when a prerender run failed or did not run.
// The deploy workflow runs this before rsync --delete, so a build without
// its page snapshots never removes the snapshots on the live server.
// Usage: node scripts/check-prerender.mjs
import { readPrerenderStatus } from "./prerenderShared.mjs";

let bad = 0;
for (const name of ["blog", "pages"]) {
  const status = await readPrerenderStatus(name);
  if (!status) {
    console.error(`[check-prerender] ${name}: no result. The prerender did not run or it crashed.`);
    bad++;
  } else if (!status.ok) {
    console.error(`[check-prerender] ${name}: FAILED (${status.written}/${status.total} pages, API ${status.apiOk ? "ok" : "unreachable"}) ${status.note}`);
    bad++;
  } else {
    console.log(`[check-prerender] ${name}: ok (${status.written}/${status.total} pages)`);
  }
}
if (bad) {
  console.error("[check-prerender] The live site was NOT changed. Check that the backend is awake, then run the deploy again.");
  process.exit(1);
}
