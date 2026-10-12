# Releasing

Releases go to Dropbox, where supporters install from the manifest URL in `module.json`.

## Once, for all modules

1. At <https://www.dropbox.com/developers/apps> create an app: **Scoped access**, **App folder**, any name.
2. On its **Permissions** tab tick `files.content.write`, `files.content.read`, `sharing.write` and
   `sharing.read`, then **Submit**.
3. With the app key and secret from its **Settings** tab:
   ```
   node build/dropbox-auth.mjs <appKey> <appSecret>
   ```
   Open the page it prints, allow access, then run it again with the code Dropbox shows:
   ```
   node build/dropbox-auth.mjs <appKey> <appSecret> <code>
   ```
   This saves `~/.config/foundry-release/dropbox.json` (readable only by you), which every module's
   release uses.

## Each release

1. Bump `version` in `module.json` and add a `CHANGELOG.md` entry; commit.
2. `npm run release`: runs the tests (if any), builds `dist/`, uploads `module.json` and the zip to
   `/<module id>/` in the app folder, and checks the manifest URL serves the new version.

The first release creates the files' shared links and writes them into `module.json` as `manifest`
and `download`; commit that. Later releases overwrite the same files, so the links never change and
Foundry offers each new version as an update.

The manifest URL to give supporters is the `manifest` value in `module.json`.
