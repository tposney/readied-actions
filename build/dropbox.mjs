// Dropbox for releases: an access token from the saved refresh token, uploads that overwrite in
// place, and each file's shared link as a direct download. Overwriting keeps the link, so the
// manifest and download URLs stay the same from one release to the next.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const CONFIG = path.join(os.homedir(), ".config", "foundry-release", "dropbox.json");

export function loadConfig() {
  if (!fs.existsSync(CONFIG)) throw new Error(`No Dropbox settings at ${CONFIG}: run build/dropbox-auth.mjs first.`);
  return JSON.parse(fs.readFileSync(CONFIG, "utf8"));
}

async function call(url, init) {
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`Dropbox ${url.split("/2/")[1] ?? url}: ${res.status} ${text}`);
    try { err.body = JSON.parse(text); } catch { err.body = text; }
    throw err;
  }
  return text ? JSON.parse(text) : null;
}

/** A short-lived access token. */
export async function accessToken({ appKey, appSecret, refreshToken }) {
  const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken });
  const auth = Buffer.from(`${appKey}:${appSecret}`).toString("base64");
  const res = await call("https://api.dropboxapi.com/oauth2/token", {
    method: "POST", headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" }, body
  });
  return res.access_token;
}

/** Upload, replacing any file at that path. */
export async function upload(token, dropboxPath, data) {
  return call("https://content.dropboxapi.com/2/files/upload", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream",
      "Dropbox-API-Arg": JSON.stringify({ path: dropboxPath, mode: "overwrite", mute: true })
    },
    body: data
  });
}

export async function exists(token, dropboxPath) {
  try {
    await call("https://api.dropboxapi.com/2/files/get_metadata", {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ path: dropboxPath })
    });
    return true;
  } catch (err) {
    if (JSON.stringify(err.body ?? "").includes("not_found")) return false;
    throw err;
  }
}

/** The file's public shared link as a direct download (dl=1), created the first time. */
export async function directLink(token, dropboxPath) {
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  let url;
  try {
    url = (await call("https://api.dropboxapi.com/2/sharing/create_shared_link_with_settings", {
      method: "POST", headers, body: JSON.stringify({ path: dropboxPath })
    })).url;
  } catch (err) {
    if (!JSON.stringify(err.body ?? "").includes("shared_link_already_exists")) throw err;
    const { links } = await call("https://api.dropboxapi.com/2/sharing/list_shared_links", {
      method: "POST", headers, body: JSON.stringify({ path: dropboxPath, direct_only: true })
    });
    url = links[0]?.url;
    if (!url) throw err;
  }
  const u = new URL(url);
  u.searchParams.set("dl", "1");
  return u.toString();
}
