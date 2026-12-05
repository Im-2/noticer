import { build } from "esbuild";
import { unlinkSync } from "node:fs";
import { pathToFileURL } from "node:url";

const out = "scripts/.snapshot-bundle.mjs";
await build({ entryPoints: ["scripts/snapshot.ts"], bundle: true, platform: "node", format: "esm", outfile: out,
  define: { "import.meta.env": "{}" } });
try {
  await import(pathToFileURL(out).href);
} finally {
  unlinkSync(out);
}
