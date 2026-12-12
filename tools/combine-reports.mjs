/**
 * Doctine · combine the CI jobs' report artifacts into one reports/ folder for tools/release-report.mjs.
 *
 * download-artifact with merge-multiple unpacks every artifact into the same folder at the same time. On 11 Dec 2026
 * backend.json arrived unreadable twice ("report corrupt"): two artifacts carried a backend.json (the code-quality
 * job's build also ran the server tests and wrote one), unpacked over each other at once. Here each artifact is
 * unpacked into its own folder first, every report is read and checked before it is copied, and a file that two
 * artifacts both carry must be identical, so a collision is named instead of silently mixed. Exit 3 = a report couldn't be read (the workflow downloads again
 * once); anything copied is exactly what a job wrote.
 *   node tools/combine-reports.mjs <downloaded-folder> <reports-folder>
 */
import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";

const [src, dest] = process.argv.slice(2);
if (!src || !dest) { console.error("usage: combine-reports.mjs <downloaded-folder> <reports-folder>"); process.exit(2); }
mkdirSync(dest, { recursive: true });
const seen = new Map();
let bad = 0, copied = 0;
const walk = (dir) => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
for (const artifact of readdirSync(src).sort()) {
  const root = join(src, artifact);
  if (!statSync(root).isDirectory()) continue;
  for (const file of walk(root)) {
    const name = file.slice(root.length + 1);
    const buf = readFileSync(file);
    if (name.endsWith(".json")) {
      try { JSON.parse(buf.toString("utf8")); }
      catch (e) { bad++; console.error(`unreadable: ${artifact}/${name} (${buf.length} bytes): ${e.message}; starts ${JSON.stringify(buf.toString("utf8", 0, 80))}`); continue; }
    }
    const prev = seen.get(name);
    if (prev) {
      if (!prev.buf.equals(buf)) { bad++; console.error(`conflict: ${name} differs between ${prev.artifact} and ${artifact}`); }
      continue;
    }
    seen.set(name, { artifact, buf });
    mkdirSync(join(dest, name, ".."), { recursive: true });
    writeFileSync(join(dest, name), buf); copied++;
  }
}
console.log(`reports combined: ${copied} files from ${readdirSync(src).length} artifacts${bad ? `, ${bad} problem(s)` : ""}`);
process.exit(bad ? 3 : 0);
