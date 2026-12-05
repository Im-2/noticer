// Writes src/snapshot.json: the event history up to now, so a first visit has something to show at once.
// Run from web/: npm run snapshot
import { writeFileSync } from "node:fs";
import { base, reactive } from "../src/config";
import { scan, type Entry } from "../src/logs";

const heads = { base: await base.getBlockNumber(), lasna: await reactive.getBlockNumber() };
const found: Record<string, Entry[]> = {};
await scan((key, entries) => (found[key] = entries), {});
const out = Object.fromEntries((["base", "lasna"] as const).map((k) => [k, {
  to: heads[k].toString(),
  entries: found[k].filter((e) => e.block <= Number(heads[k])).sort((a, b) => a.block - b.block || a.index - b.index),
}]));
writeFileSync("src/snapshot.json", JSON.stringify(out) + "\n");
console.log(heads, "events:", out.base.entries.length, out.lasna.entries.length);
