// One-time Dropbox set-up for releases. With a Dropbox app's key and secret:
//   node build/dropbox-auth.mjs <appKey> <appSecret>          prints the page to approve access
//   node build/dropbox-auth.mjs <appKey> <appSecret> <code>   saves the settings the release uses
// The settings (a long-lived refresh token) go to ~/.config/foundry-release/dropbox.json, readable
// only by you, and are shared by every module's release.
import fs from "node:fs";
import path from "node:path";
import { CONFIG } from "./dropbox.mjs";

const [appKey, appSecret, code] = process.argv.slice(2);
if (!appKey || !appSecret) {
  console.error("Usage: node build/dropbox-auth.mjs <appKey> <appSecret> [code]");
  process.exit(1);
}
if (!code) {
  console.log("Open this page, allow access, then run again with the code it shows:\n");
  console.log(`https://www.dropbox.com/oauth2/authorize?client_id=${encodeURIComponent(appKey)}&response_type=code&token_access_type=offline`);
  process.exit(0);
}

const res = await fetch("https://api.dropboxapi.com/oauth2/token", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ code, grant_type: "authorization_code", client_id: appKey, client_secret: appSecret })
});
const body = await res.json();
if (!res.ok || !body.refresh_token) {
  console.error("Dropbox refused the code:", JSON.stringify(body));
  process.exit(1);
}
fs.mkdirSync(path.dirname(CONFIG), { recursive: true, mode: 0o700 });
fs.writeFileSync(CONFIG, JSON.stringify({ appKey, appSecret, refreshToken: body.refresh_token }, null, 2), { mode: 0o600 });
console.log(`Saved ${CONFIG}`);
