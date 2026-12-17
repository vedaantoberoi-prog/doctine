/** Read-only check inside an isolated, immutable restore directory. Never log identifiers. */
import { createHash } from "node:crypto";
import { createReadStream, lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const buckets = ["health-documents", "practitioner-credentials"];
const requireMatch = ok => { if (!ok) throw new Error("restore_mismatch"); };
const digest = text => createHash("sha256").update(text).digest("hex");
const hash = /^[a-f0-9]{64}$/;
function inventory(root, prefix = "", result = new Set()) {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const key = prefix + entry.name;
    requireMatch(!entry.isSymbolicLink());
    if (entry.isDirectory()) inventory(join(root, entry.name), key + "/", result);
    else {
      requireMatch(entry.isFile() && lstatSync(join(root, entry.name)).nlink === 1);
      result.add(key);
    }
  }
  return result;
}
export async function reconcile(root, db, excluded) {
  requireMatch(lstatSync(root).isDirectory() && Array.isArray(db) && Array.isArray(excluded));
  const disk = inventory(root);
  requireMatch(disk.delete("manifest.json"));
  const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
  requireMatch(Object.keys(manifest.buckets).length === buckets.length);
  const blocked = new Set(excluded);
  requireMatch(excluded.every(v => typeof v === "string" && hash.test(v)));
  const expected = new Map();
  for (const row of db) {
    requireMatch(typeof row.key === "string" && hash.test(row.key) && !expected.has(row.key));
    requireMatch(!blocked.has(row.key) && Number.isSafeInteger(row.bytes) && row.bytes >= 0);
    expected.set(row.key, row.bytes);
  }
  for (const bucket of buckets) {
    const group = manifest.buckets[bucket];
    requireMatch(group && !group.missing && Array.isArray(group.files));
    for (const file of group.files) {
      requireMatch(typeof file.path === "string" && file.path.split("/").every(part => part && part !== "." && part !== ".." && !part.includes("\\")));
      const rel = bucket + "/" + file.path, id = digest(rel);
      requireMatch(disk.delete(rel) && expected.has(id) && expected.get(id) === file.size);
      expected.delete(id);
      const bytes = createHash("sha256");
      let size = 0;
      for await (const chunk of createReadStream(join(root, rel))) { size += chunk.length; bytes.update(chunk); }
      requireMatch(size === file.size && bytes.digest("hex") === file.sha256);
    }
  }
  requireMatch(!expected.size && !disk.size && db.length > 0);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [root, database, exclusions] = process.argv.slice(2);
    const json = path => JSON.parse(readFileSync(path, "utf8"));
    await reconcile(root, json(database), json(exclusions));
    console.log("Restore inventory matches.");
  } catch {
    console.error("Restore verification failed. Keep the restore isolated.");
    process.exitCode = 1;
  }
}
