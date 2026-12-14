# Tab Closer for GlobalProtect

A Chrome extension that closes the browser tab GlobalProtect VPN leaves open
after you sign in.

When you sign in to GlobalProtect with SAML (single sign-on), your browser
ends on an "Authentication Complete" page. That page passes your sign-in to
the GlobalProtect app, then stays open. This extension closes it for you.

This project is not made by or linked to Palo Alto Networks.

## Install

1. Clone this repo.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick this folder.

## Turn it on for your VPN

The extension does nothing until you allow it on your VPN's site.

1. Sign in to GlobalProtect as usual.
2. On the "Authentication Complete" page, click the extension's icon in the
   toolbar.
3. Click **Close these tabs automatically**, then **Allow**.

Do this once for each VPN site you use. Some companies use one site for the
portal and others for gateways.

You can see and remove sites from the same menu.

## When it closes the tab

It only closes the tab when the page says the sign-in worked. Error pages
stay open so you can read them.

It waits until it is safe. Chrome may ask "Open GlobalProtect?" first, and
closing the tab then would cancel your sign-in. So the tab closes when:

- another app takes focus (usually GlobalProtect opening), or
- you switch to another tab in the same window.

**Tip:** in Chrome's "Open GlobalProtect?" prompt, tick **Always allow**. Then
Chrome opens GlobalProtect without asking and the tab closes sooner.

## Permissions

- **Site access, only for sites you add.** Used to read the sign-in page on
  your VPN site. The extension only runs on the `/SAML20/SP/ACS` page there.
- **activeTab.** Lets the menu check the page you opened it on.
- **scripting.** Runs the check on your VPN site.
- **storage.** Remembers which tabs are waiting to close.

None of these show a warning when you install.

## Privacy

The extension does not collect or send any data.

The sign-in page holds a short-lived session cookie. The extension reads only
the "sign-in worked" flag next to it, on your own computer. It never stores,
logs or sends the cookie.

## Development

Plain JavaScript with no build step. You need [Bun](https://bun.sh) to run
the tests. There are no other dependencies.

```sh
bun test           # unit tests
bun run test:e2e   # loads the extension into headless Chrome
```

The end-to-end test needs Chrome or Chromium. If it is not in the usual
place, set `CHROME_PATH` to its binary.

See [testing/README.md](testing/README.md) for the checks you still need to
do by hand.

Do not commit pages saved from a real sign-in. They hold real session
cookies. `tmp/` is ignored by git for this. Before you commit, run:

```sh
bun run check:leaks
```

It looks for real cookies in your files. Test pages must use a fake cookie
that starts with `FAKE`. CI runs the same check on every commit, but by then
the cookie is already public, so check first.

## Build

```sh
./build.sh
```

This makes a zip in `dist/` that you can upload to the Chrome Web Store.

## Release

Releases are made by [release-please](https://github.com/googleapis/release-please).
Do not change `version` in `manifest.json` by hand.

1. Write commit messages as [Conventional Commits](https://www.conventionalcommits.org/).
   `fix:` makes a patch release and `feat:` makes a minor release.
2. After each push to `main`, GitHub runs the tests. If they pass, it opens or
   updates a release pull request. That pull request sets the new version in
   `manifest.json` and adds the changes to `CHANGELOG.md`.
3. Merge the release pull request when you want to release.

GitHub then makes a draft release and a version tag. The tag starts the
**Publish** workflow, which builds the zip, attaches it and publishes the
release. If that fails, the release stays a draft: fix the problem, then
re-run the failed Publish run from the **Actions** tab. Do not push version
tags by hand. You still upload the zip to the Chrome Web Store yourself.

### One-time setup

The release workflow uses the
[Release Mate](https://github.com/release-mate/action) GitHub App, so that the
release pull request runs CI like any other pull request.

1. [Register a GitHub App](https://github.com/settings/apps/new) on your
   account. Turn off webhooks. Give it read and write access to
   **Contents**, **Pull requests** and **Issues**.
2. Make a private key for it and note its Client ID.
3. Install the app on this repo only.
4. Add two repo secrets (**Settings → Secrets and variables → Actions**):
   `RELEASE_MATE_CLIENT_ID` and `RELEASE_MATE_PRIVATE_KEY` (the whole `.pem`
   file).

Until this is done, the release workflow fails after the tests pass.
