// Runs on GlobalProtect SAML pages (see sites.js for the path). Needs detect.js.
//
// The page does not close itself. It tells the background worker the tab is
// safe to close, and the worker closes it once you leave Chrome or the tab.
// Closing straight away could cancel Chrome's "Open GlobalProtect?" prompt.

(function () {
  // The background worker may inject this into a page that already ran it.
  if (globalThis.__gpTabCloserLoaded) return;
  globalThis.__gpTabCloserLoaded = true;

  if (!gpCallbackSucceeded(gpFindCallbackUrl(document))) return;

  function tell(type) {
    // The worker sends no reply, so ignore "port closed" errors.
    chrome.runtime.sendMessage({ type: type }).catch(function () {});
  }

  // Chrome can load a page in the background before you open it (prerender),
  // for example when you type an address you have visited before. The page is
  // not in its tab yet, so the worker would ignore the message. Wait until the
  // page is shown.
  if (document.prerendering) {
    document.addEventListener(
      "prerenderingchange",
      function () { tell("gp-auth-success"); },
      { once: true }
    );
  } else {
    tell("gp-auth-success");
  }

  window.addEventListener("pagehide", function () { tell("gp-page-left"); });

  // Back/forward cache: the page comes back without running this script again.
  window.addEventListener("pageshow", function (event) {
    if (event.persisted) tell("gp-auth-success");
  });
})();
