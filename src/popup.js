// Toolbar popup: turn auto-close on or off for the current site, and list the
// sites it is on for. Site access is held as optional host permissions; the
// background worker reacts to permission changes and (un)registers scripts.

import {
  describeSitePattern,
  sitePatternForUrl,
  sitePatterns,
} from "./sites.js";

const currentSection = document.getElementById("current");
const currentStatus = document.getElementById("current-status");
const toggle = document.getElementById("toggle");
const siteList = document.getElementById("sites");
const emptyText = document.getElementById("empty");

// activeTab gives access to the tab the popup was opened on.
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const currentPattern = tab?.url ? sitePatternForUrl(tab.url) : null;
const onGpPage = currentPattern ? await looksLikeGpPage(tab.id) : false;

// What the toggle does next. Set by render(), read by the click handler.
let toggleAction = null;

toggle.addEventListener("click", () => {
  // permissions.request must run straight from the click, with no await first.
  const origins = [currentPattern];
  const change =
    toggleAction === "remove"
      ? chrome.permissions.remove({ origins })
      : chrome.permissions.request({ origins });
  change.then(render, showError);
});

await render();

async function looksLikeGpPage(tabId) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () =>
        document.querySelector('a[href^="globalprotectcallback:"]') !== null,
    });
    return result === true;
  } catch {
    // Pages like the Chrome Web Store block scripts.
    return false;
  }
}

async function render() {
  const { origins = [] } = await chrome.permissions.getAll();
  const allowed = sitePatterns(origins);
  await renderCurrent(allowed);
  renderList(allowed);
}

async function renderCurrent(allowed) {
  if (!currentPattern) {
    currentSection.hidden = true;
    return;
  }
  currentSection.hidden = false;
  toggle.hidden = false;

  const site = describeSitePattern(currentPattern);
  const enabled = await chrome.permissions.contains({
    origins: [currentPattern],
  });

  if (enabled && !allowed.includes(currentPattern)) {
    // Covered by a wider grant, such as "All HTTPS sites".
    currentStatus.textContent = `On for ${site} through a wider site setting below.`;
    toggle.hidden = true;
    toggleAction = null;
  } else if (enabled) {
    currentStatus.textContent = `On: tabs from ${site} close after you sign in.`;
    toggle.textContent = "Turn off for this site";
    toggleAction = "remove";
  } else if (onGpPage) {
    currentStatus.textContent = `GlobalProtect sign-in page found on ${site}.`;
    toggle.textContent = "Close these tabs automatically";
    toggleAction = "request";
  } else {
    currentStatus.textContent =
      `${site} does not look like a GlobalProtect sign-in page. ` +
      `Open this menu on the "Authentication Complete" page instead.`;
    toggle.textContent = "Turn on for this site anyway";
    toggleAction = "request";
  }
}

function renderList(allowed) {
  emptyText.hidden = allowed.length > 0;
  siteList.replaceChildren(
    ...allowed.map((pattern) => {
      const item = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = describeSitePattern(pattern);

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";
      remove.addEventListener("click", () => {
        chrome.permissions
          .remove({ origins: [pattern] })
          .then(render, showError);
      });

      item.append(name, remove);
      return item;
    })
  );
}

function showError(error) {
  currentSection.hidden = false;
  currentStatus.textContent = `Could not change site access: ${error.message}`;
}
