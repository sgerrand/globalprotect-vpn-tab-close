// End-to-end test: loads the extension into a throwaway headless Chrome and
// drives the fake sign-in pages in testing/fixtures.
//
//   bun run test:e2e
//
// Needs Chrome or Chromium. Set CHROME_PATH if it is not in a usual place.
//
// The test copy of the extension is granted http://localhost up front, because
// headless Chrome can't click the "Allow" prompt the popup asks for. It also
// can't test "Chrome lost focus to another app": headless has no OS focus.
// Check both by hand (see testing/README.md).

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, normalize } from "node:path";

setDefaultTimeout(30_000);

const ROOT = join(import.meta.dir, "..", "..");
const FIXTURES = join(ROOT, "testing", "fixtures");
const SUCCESS = "/SAML20/SP/ACS/";
const FAILURE = "/SAML20/SP/ACS-failure/";

const CHROME = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].find((path) => path && existsSync(path));

// ---- Fake VPN site ---------------------------------------------------------

// Every request the fake site gets, so tests can tell a fresh load from a
// prerendered or cached page.
const requests = [];

function startServer() {
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      requests.push({ url: url.pathname + url.search, purpose: request.headers.get("sec-purpose") });

      if (url.pathname === "/launcher") {
        // Asks Chrome to prerender the success page, like the omnibox does
        // for an address you have typed before.
        const target = `${SUCCESS}?case=prerender`;
        return html(`<!DOCTYPE html><title>launcher</title>
          <script type="speculationrules">{"prerender":[{"source":"list","urls":["${target}"]}]}</script>
          <a id="go" href="${target}">go</a>`);
      }
      if (url.pathname === "/elsewhere") {
        return html("<!DOCTYPE html><title>elsewhere</title><p>Another page</p>");
      }

      const file = normalize(join(FIXTURES, url.pathname, "index.html"));
      if (!file.startsWith(FIXTURES) || !existsSync(file)) {
        return new Response("Not found", { status: 404 });
      }
      return html(readFileSync(file, "utf8"));
    },
  });
}

function html(body) {
  return new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
}

function requestCount(path) {
  return requests.filter((r) => r.url === path).length;
}

// ---- Chrome DevTools Protocol over --remote-debugging-pipe -----------------

class Cdp {
  #nextId = 0;
  #pending = new Map();
  #buffer = "";
  #input;

  constructor(input, output) {
    this.#input = input;
    output.setEncoding("utf8");
    output.on("data", (chunk) => this.#receive(chunk));
  }

  #receive(chunk) {
    this.#buffer += chunk;
    let end;
    while ((end = this.#buffer.indexOf("\0")) !== -1) {
      const message = JSON.parse(this.#buffer.slice(0, end));
      this.#buffer = this.#buffer.slice(end + 1);
      const waiter = this.#pending.get(message.id);
      if (!waiter) continue;
      this.#pending.delete(message.id);
      if (message.error) waiter.reject(new Error(`${waiter.method}: ${message.error.message}`));
      else waiter.resolve(message.result);
    }
  }

  send(method, params = {}, sessionId = undefined) {
    const id = ++this.#nextId;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject, method });
      this.#input.write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });
  }
}

// Retries `check` until it returns something truthy. Errors count as "not
// yet": a new service worker, for one, has no `chrome` API for a moment.
async function waitFor(check, what, timeout = 5_000) {
  const deadline = Date.now() + timeout;
  let lastError;
  for (;;) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${what}`, { cause: lastError });
    }
    await Bun.sleep(100);
  }
}

// ---- Test setup ------------------------------------------------------------

let server, base, chrome, cdp, workDir, workerSession;

beforeAll(async () => {
  if (!CHROME) throw new Error("Chrome not found. Set CHROME_PATH to its binary.");

  server = startServer();
  base = `http://localhost:${server.port}`;
  workDir = mkdtempSync(join(tmpdir(), "gp-tab-closer-e2e-"));

  // Test copy of the extension, with the fake site's access pre-granted.
  const extension = join(workDir, "extension");
  for (const part of ["manifest.json", "src", "icons"]) {
    cpSync(join(ROOT, part), join(extension, part), { recursive: true });
  }
  const manifestPath = join(extension, "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.host_permissions = ["http://localhost/*"];
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

  chrome = spawn(
    CHROME,
    [
      "--headless",
      "--remote-debugging-pipe",
      "--enable-unsafe-extension-debugging",
      `--user-data-dir=${join(workDir, "profile")}`,
      "--no-first-run",
      "--no-default-browser-check",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] }
  );
  cdp = new Cdp(chrome.stdio[3], chrome.stdio[4]);

  const { id } = await cdp.send("Extensions.loadUnpacked", { path: extension });
  const worker = await waitFor(async () => {
    const { targetInfos } = await cdp.send("Target.getTargets");
    return targetInfos.find((t) => t.type === "service_worker" && t.url.includes(id));
  }, "the extension's service worker");
  // Staying attached also keeps the worker from stopping mid-test.
  ({ sessionId: workerSession } = await cdp.send("Target.attachToTarget", {
    targetId: worker.targetId,
    flatten: true,
  }));
  await waitFor(
    async () => (await inWorker("chrome.scripting.getRegisteredContentScripts()")).length > 0,
    "the content script to be registered"
  );
});

afterAll(async () => {
  if (chrome && chrome.exitCode === null) {
    const exited = new Promise((resolve) => chrome.once("exit", resolve));
    chrome.kill();
    await Promise.race([exited, Bun.sleep(5_000)]);
  }
  server?.stop(true);
  if (workDir) rmSync(workDir, { recursive: true, force: true });
});

// ---- Helpers ---------------------------------------------------------------

async function evaluate(expression, sessionId) {
  const { result, exceptionDetails } = await cdp.send(
    "Runtime.evaluate",
    { expression, awaitPromise: true, returnByValue: true, userGesture: true },
    sessionId
  );
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}

function inWorker(expression) {
  return evaluate(expression, workerSession);
}

async function inPage(targetId, expression) {
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  try {
    return await evaluate(expression, sessionId);
  } finally {
    await cdp.send("Target.detachFromTarget", { sessionId });
  }
}

// The URLs of the tabs waiting to close.
function armedUrls() {
  return inWorker(`chrome.storage.session.get("armedTabIds").then(({ armedTabIds = [] }) =>
    Promise.all(armedTabIds.map((id) => chrome.tabs.get(id).then((t) => t.url, () => null)))
  )`);
}

async function openTab(path) {
  const { targetId } = await cdp.send("Target.createTarget", { url: base + path });
  return targetId;
}

async function isOpen(targetId) {
  const { targetInfos } = await cdp.send("Target.getTargets");
  return targetInfos.some((t) => t.targetId === targetId);
}

async function switchToNewTab() {
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  await cdp.send("Target.activateTarget", { targetId });
  return targetId;
}

async function closeTabs(...targetIds) {
  for (const targetId of targetIds) {
    if (await isOpen(targetId)) await cdp.send("Target.closeTarget", { targetId });
  }
  await waitFor(async () => (await armedUrls()).length === 0, "no tabs to be waiting to close");
}

// ---- Tests -----------------------------------------------------------------

describe("Tab Closer for GlobalProtect in headless Chrome", () => {
  test("runs only on the SAML ACS path of allowed sites", async () => {
    const scripts = await inWorker("chrome.scripting.getRegisteredContentScripts()");
    expect(scripts).toHaveLength(1);
    expect(scripts[0].matches).toEqual(["http://localhost/SAML20/SP/ACS*"]);
    expect(scripts[0].runAt).toBe("document_end");
  });

  test("closes a successful sign-in tab after you switch tabs", async () => {
    const path = `${SUCCESS}?case=success`;
    const tab = await openTab(path);
    await waitFor(async () => (await armedUrls()).includes(base + path), "the tab to wait to close");

    const other = await switchToNewTab();
    await waitFor(async () => !(await isOpen(tab)), "the tab to close");
    await closeTabs(other);
  });

  test("keeps a failed sign-in tab open", async () => {
    const tab = await openTab(FAILURE);
    await waitFor(() => inPage(tab, `document.readyState === "complete"`), "the page to load");
    await Bun.sleep(500);
    expect(await armedUrls()).toEqual([]);

    const other = await switchToNewTab();
    await Bun.sleep(1_000);
    expect(await isOpen(tab)).toBe(true);
    await closeTabs(tab, other);
  });

  test("waits for a prerendered page to be shown", async () => {
    const path = `${SUCCESS}?case=prerender`;
    const tab = await openTab("/launcher");
    await waitFor(
      () => requests.some((r) => r.url === path && r.purpose?.includes("prerender")),
      "Chrome to prerender the success page"
    );
    await Bun.sleep(1_000);
    expect(await armedUrls()).toEqual([]);

    await inPage(tab, `document.getElementById("go").click()`);
    await waitFor(async () => (await armedUrls()).includes(base + path), "the shown page to wait to close");
    expect(requestCount(path)).toBe(1); // Chrome used the prerendered page.

    const other = await switchToNewTab();
    await waitFor(async () => !(await isOpen(tab)), "the tab to close");
    await closeTabs(other);
  });

  test("waits again when a page comes back from the back/forward cache", async () => {
    const path = `${SUCCESS}?case=bfcache`;
    const tab = await openTab(path);
    await waitFor(async () => (await armedUrls()).includes(base + path), "the tab to wait to close");

    await inPage(tab, `location.href = "/elsewhere"`);
    await waitFor(async () => (await armedUrls()).length === 0, "leaving the page to cancel the close");

    await inPage(tab, "history.back()");
    await waitFor(async () => (await armedUrls()).includes(base + path), "the restored page to wait to close");
    expect(requestCount(path)).toBe(1); // Restored from the cache, not loaded again.

    const other = await switchToNewTab();
    await waitFor(async () => !(await isOpen(tab)), "the tab to close");
    await closeTabs(other);
  });
});
