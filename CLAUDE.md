# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A Chrome extension (Manifest V3, "Tab Closer for GlobalProtect") that closes the
"Authentication Complete" tab GlobalProtect VPN leaves open after a SAML sign-in.
Plain JavaScript, no build step, no npm dependencies. Bun is the only tool needed.

## Commands

```sh
bun test                                   # unit tests (test/*.test.js)
bun test -t "acsMatchesFor"                # tests whose name matches
bun test test/sites.test.js                # one file
bun run test:e2e                           # headless Chrome end-to-end test
bun run check:leaks                        # look for real sign-in cookies (add --history for all commits)
bun test ./test/e2e/extension.e2e.js -t prerender   # one e2e test
./build.sh                                 # zip for the Chrome Web Store -> dist/
python3 -m http.server 8080 --directory testing/fixtures   # fake pages for manual testing
```

There is no linter. To try the extension, load the repo root unpacked from
`chrome://extensions`, then reload it there after changing `src/`.

## How it works

The flow spans several files:

1. **Site access is the source of truth.** Users allow each VPN site from the
   toolbar popup (`src/popup.js`), which calls `chrome.permissions.request`
   against `optional_host_permissions`. Nothing is hard-coded per org.
2. **Dynamic content script.** `src/background.js` syncs one registered content
   script (`id: "gp-success-page"`) to `chrome.permissions.getAll()` on install,
   startup and permission changes. Match patterns come from `acsMatchesFor()` in
   `src/sites.js`, which limits each allowed site to `ACS_PATH`
   (`/SAML20/SP/ACS*`). When a site is newly allowed, it also injects into tabs
   already open on it.
3. **Detection.** `src/detect.js` + `src/content.js` run together as classic
   scripts. Success means the page's `globalprotectcallback:<base64>` link or
   meta refresh decodes to XML with `<saml-auth-status>1</saml-auth-status>`.
   That payload also holds the user's prelogin cookie: never log, store or send it.
4. **Mark, then close later.** The content script sends `gp-auth-success`;
   the worker stores the tab ID in `chrome.storage.session` (the service worker
   can stop at any time). It closes marked tabs only on
   `windows.onFocusChanged(WINDOW_ID_NONE)` (another app took focus) or
   `tabs.onActivated` away from the tab in the same window.

## Constraints that are easy to break

- **Never close on page load or page `blur`.** The page hands off to the
  GlobalProtect app through Chrome's "Open GlobalProtect?" external-protocol
  prompt. Closing the tab while it shows cancels the sign-in, and the prompt
  itself can blur the page.
- **Prerender and back/forward cache.** Chrome may prerender the page (sender
  `frameId` non-zero, `documentLifecycle: "prerender"`), and the worker ignores
  such messages. So `content.js` waits for `prerenderingchange`, re-sends on
  `pageshow` with `persisted`, and sends `gp-page-left` on `pagehide`.
- **Scripts can be injected twice into one page.** `detect.js` must only use
  `var` and function declarations (`const`/`let` would throw on re-run);
  `content.js` guards with `globalThis.__gpTabCloserLoaded`.
- **`permissions.request` needs the user gesture.** In the popup's click handler
  it must be called before any `await`. The popup may close while Chrome's
  prompt shows, so registration lives in the worker's `permissions.onAdded`.
- **Keep two lists in sync:** `optional_host_permissions` in `manifest.json` and
  `LOCAL_HOSTS` in `src/sites.js` (plain http is only for localhost testing).
- All worker state changes go through `serial()` in `background.js` so storage
  updates and tab closes never overlap.
- `src/sites.js` has no `chrome.*` calls so Bun can unit test it. It is an ES
  module shared by the module service worker and the popup.

## Tests

- Unit tests use the `node:test` and `node:assert` APIs, run by `bun test`.
  `detect.js` is a classic script, so `test/detect.test.js` runs it in a
  `node:vm` context (twice, to catch redeclaration errors).
- The e2e test (`test/e2e/extension.e2e.js`, `bun:test`) is named `.e2e.js` so
  plain `bun test` skips it. It serves `testing/fixtures` with `Bun.serve`,
  launches the installed Chrome headless over `--remote-debugging-pipe`, and
  loads a temp copy of the extension with `Extensions.loadUnpacked` (branded
  Chrome ignores `--load-extension`). The copy pre-grants `http://localhost/*`
  because headless can't click "Allow". Set `CHROME_PATH` for a non-default
  Chrome.
- Not covered automatically (see `testing/README.md`): the popup's allow
  prompt, losing focus to another app, and the real "Open GlobalProtect?" prompt.
- CI (`.github/workflows/ci.yml`) runs both on pushes to `main` and on PRs,
  with the runner's Google Chrome and the Bun version in `package.json`'s
  `packageManager`. Actions are pinned to commit SHAs; Dependabot updates them.
- Releases use release-please. Every push to `main` runs
  `.github/workflows/release.yml`: `ci.yml` (`workflow_call`) first, then
  release-please through `release-mate/action`'s reusable workflow, which uses
  a GitHub App token (secrets `RELEASE_MATE_CLIENT_ID`,
  `RELEASE_MATE_PRIVATE_KEY`) so the release PR triggers CI. Merging the
  release PR creates a draft release plus tag (`draft` and `force-tag-creation`
  in `release-please-config.json`).
- The `v*` tag push starts `.github/workflows/publish.yml`. That only works
  because the tag is made with the app token: tags made with `GITHUB_TOKEN`
  start no workflows, and draft releases fire no `release` events. It checks
  the tag matches `manifest.json`, runs `build.sh`, waits up to 5 minutes for
  the draft to exist (the tag can come first), uploads the zip and publishes
  the draft. Uploading to the Chrome Web Store is still manual.
- release-please owns `manifest.json`'s `version` (via `extra-files`),
  `.release-please-manifest.json` and `CHANGELOG.md`; don't edit them by hand.
  Version bumps come from Conventional Commit types, so commit messages matter.

## Sensitive files

`tmp/` (gitignored) holds pages saved from real sign-ins, which contain live
session cookies. Never commit them or copy them into fixtures; fixtures use fake
payloads (`FAKE-COOKIE-FOR-TESTING`).

`scripts/check-leaks.js` (run in CI with `--history`) fails on any
`<prelogin-cookie>` whose value doesn't start with `FAKE`, including ones inside
base64 `globalprotectcallback:` payloads. It prints only where, never the value.
Tests that need a real-looking cookie must build the tag from pieces (see
`test/check-leaks.test.js`), or the check fails on the test itself.
