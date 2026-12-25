// Run npm run build first. Never copy the repository, .env, .dev.vars, maps,
// or Worker/DO source into a public upload directory. Does not deploy.
import { cp, mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
const src = dirname(fileURLToPath(import.meta.url));
const root = resolve(src, "../.."), input = join(root, "dist/client");
const out = join(root, "dist/pages-alternate");
const names = await readdir(join(input, "assets"), { withFileTypes: true });
if (!names.length || !names.every(e => e.isFile() && /^[\w.-]+\.(?:js|css|png|svg|webp|woff2)$/.test(e.name)))
  throw Error("Unexpected client asset; check before publishing.");
await stat(join(input, "index.html"));
await rm(out, { recursive: true, force: true });
await mkdir(join(out, "assets"), { recursive: true });
for (const f of ["index.html", ...names.map(e => "assets/" + e.name)]) await cp(join(input, f), join(out, f));
for (const f of ["_worker.js", "_routes.json"]) await cp(join(src, f), join(out, f));
for (const f of ["index.html", ...names.map(e => "assets/" + e.name), "_worker.js", "_routes.json"].sort()) {
  console.log(createHash("sha256").update(await readFile(join(out, f))).digest("hex"), f);
}
