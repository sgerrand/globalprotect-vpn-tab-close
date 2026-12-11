// Service worker: keeps the content script registered for the sites the user
// allowed, and closes "armed" success tabs once it is safe.
//
// A tab is armed when content.js finds a successful sign-in on it. Chrome may
// still be showing its "Open GlobalProtect?" prompt at that point, and closing
// the tab would cancel the prompt and break the sign-in. So an armed tab is
// only closed when:
//   - Chrome loses focus to another app (usually GlobalProtect opening), or
//   - you switch to another tab in the same window.
// A plain page `blur` is not used: the prompt itself can blur the page.

import { acsMatchesFor } from "./sites.js";

const SCRIPT_ID = "gp-success-page";
const CONTENT_FILES = ["src/detect.js", "src/content.js"];
const ARMED_KEY = "armedTabIds";

// Runs tasks one at a time, so storage updates and tab closes never overlap.
let queue = Promise.resolve();
function serial(task) {
  const result = queue.then(task);
  queue = result.catch((error) => console.error(error));
  return result;
}

// ---- Content script registration ------------------------------------------

// Registers the content script for exactly the sites the user has allowed.
async function syncContentScripts() {
  const { origins = [] } = await chrome.permissions.getAll();
  const matches = acsMatchesFor(origins);

  const registered = await chrome.scripting.getRegisteredContentScripts({
    ids: [SCRIPT_ID],
  });
  if (registered.length > 0) {
    await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  }
  if (matches.length > 0) {
    await chrome.scripting.registerContentScripts([
      {
        id: SCRIPT_ID,
        matches,
        js: CONTENT_FILES,
        // Before the load event, so the tab is armed before the page's meta
        // refresh hands off to GlobalProtect.
        runAt: "document_end",
        persistAcrossSessions: true,
      },
    ]);
  }
}

// Runs the content script in tabs already open on a newly allowed site, so
// the page you allowed it from is handled straight away.
async function injectIntoOpenTabs(origins) {
  const matches = acsMatchesFor(origins);
  if (matches.length === 0) return;
  const tabs = await chrome.tabs.query({ url: matches });
  await Promise.all(
    tabs.map((tab) =>
      chrome.scripting
        .executeScript({ target: { tabId: tab.id }, files: CONTENT_FILES })
        .catch(() => {})
    )
  );
}

chrome.runtime.onInstalled.addListener(() => serial(syncContentScripts));
chrome.runtime.onStartup.addListener(() => serial(syncContentScripts));
chrome.permissions.onRemoved.addListener(() => serial(syncContentScripts));
chrome.permissions.onAdded.addListener(({ origins = [] }) =>
  serial(async () => {
    await syncContentScripts();
    await injectIntoOpenTabs(origins);
  })
);

// ---- Armed tabs ----------------------------------------------------------

// Kept in session storage because the service worker can stop at any time.
async function getArmed() {
  const { [ARMED_KEY]: ids = [] } = await chrome.storage.session.get(ARMED_KEY);
  return ids;
}

async function setArmed(ids) {
  await chrome.storage.session.set({ [ARMED_KEY]: ids });
}

async function arm(tabId) {
  const ids = await getArmed();
  if (!ids.includes(tabId)) await setArmed([...ids, tabId]);
}

async function disarm(tabId) {
  const ids = await getArmed();
  if (ids.includes(tabId)) await setArmed(ids.filter((id) => id !== tabId));
}

// Makes the most recently used other tab active, so closing the success tab
// takes you back where you were rather than to the tab on its right.
async function activateLastUsedTab(closing) {
  const others = await chrome.tabs.query({
    windowId: closing.windowId,
    active: false,
  });
  if (others.length === 0) return;
  const last = others.reduce((a, b) =>
    (b.lastAccessed ?? 0) > (a.lastAccessed ?? 0) ? b : a
  );
  await chrome.tabs.update(last.id, { active: true });
}

async function closeArmedTabs(shouldClose) {
  for (const tabId of await getArmed()) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) {
      await disarm(tabId);
      continue;
    }
    if (!shouldClose(tab)) continue;

    // Disarm first: activating another tab fires onActivated again.
    await disarm(tabId);
    if (tab.active) await activateLastUsedTab(tab);
    await chrome.tabs.remove(tabId).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((message, sender) => {
  // Only the page shown in the tab counts. A prerendered page has a non-zero
  // frameId and lifecycle "prerender"; content.js waits for it to be shown.
  const tabId = sender.tab?.id;
  if (tabId === undefined || sender.frameId !== 0) return;
  if (sender.documentLifecycle && sender.documentLifecycle !== "active") return;

  if (message?.type === "gp-auth-success") serial(() => arm(tabId));
  else if (message?.type === "gp-page-left") serial(() => disarm(tabId));
});

// Chrome lost focus to another app, most likely GlobalProtect.
chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId !== chrome.windows.WINDOW_ID_NONE) return;
  serial(() => closeArmedTabs(() => true));
});

// You switched away from the success tab within its window.
chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  serial(() =>
    closeArmedTabs((tab) => tab.windowId === windowId && tab.id !== tabId)
  );
});

chrome.tabs.onRemoved.addListener((tabId) => serial(() => disarm(tabId)));
