// Release to Dropbox: package the module and upload module.json and the zip to /<id>/ in the
// Dropbox app folder. The first release creates the files' shared links and writes them into
// module.json as the manifest and download URLs (commit that change); later releases overwrite the
// same files, so the links don't change and Foundry sees each new version as an update.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { loadConfig, accessToken, upload, exists, directLink } from "./dropbox.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const manifestPath = path.join(root, "module.json");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
let manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const { id, version } = manifest;
const remote = (file) => `/${id}/${file}`;
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, stdio: "inherit" });

const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim();
if (dirty) console.warn(`Note: uncommitted changes will be in this release:\n${dirty}\n`);
if (pkg.scripts?.test) run("npm", ["test", "--silent"]);

const token = await accessToken(loadConfig());

// the links first: module.json carries them, inside the zip as well as beside it
for (const file of ["module.json", `${id}.zip`]) {
  if (!await exists(token, remote(file))) await upload(token, remote(file), Buffer.from("placeholder"));
}
const urls = { manifest: await directLink(token, remote("module.json")), download: await directLink(token, remote(`${id}.zip`)) };
if (manifest.manifest !== urls.manifest || manifest.download !== urls.download) {
  manifest = { ...manifest, ...urls };
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log("module.json now has the Dropbox manifest and download URLs: commit it.");
}

run("npm", ["run", "package", "--silent"]);
const dist = path.join(root, "dist");
await upload(token, remote(`${id}.zip`), fs.readFileSync(path.join(dist, `${id}.zip`)));
await upload(token, remote("module.json"), fs.readFileSync(path.join(dist, "module.json")));

// what Foundry will read
const live = await (await fetch(urls.manifest)).json();
if (live.version !== version) throw new Error(`The manifest at ${urls.manifest} says ${live.version}, not ${version}`);
console.log(`Released ${id} ${version}\n  Manifest: ${urls.manifest}`);
