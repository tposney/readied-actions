// Build the release: dist/readied-actions.zip with only the files Foundry needs, and a copy of
// module.json beside it for the manifest URL. Tests, development modules and notes stay out.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const FILES = ["module.json", "scripts", "styles", "lang", "LICENSE", "README.md", "CHANGELOG.md"];
const dist = path.join(root, "dist");
const zip = path.join(dist, "readied-actions.zip");

fs.mkdirSync(dist, { recursive: true });
fs.rmSync(zip, { force: true });
execFileSync("zip", ["-qr", zip, ...FILES], { cwd: root, stdio: "inherit" });
fs.copyFileSync(path.join(root, "module.json"), path.join(dist, "module.json"));
console.log(`Built ${path.relative(root, zip)} (${(fs.statSync(zip).size / 1024).toFixed(1)} KB)`);
