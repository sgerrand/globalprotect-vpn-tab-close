// Pure helpers for turning the sites a user allows into content script
// match patterns. No chrome.* calls here, so Node can test it.

// PAN-OS serves the SAML sign-in result (the "Authentication Complete" page)
// from this path on the portal and on each gateway.
export const ACS_PATH = "/SAML20/SP/ACS";

// Plain http is only allowed for local test pages. This must match
// optional_host_permissions in manifest.json.
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

const SITE_PATTERN = /^(https?):\/\/([^/]+)\/\*$/;

// The host permission pattern for the site a page is on, such as
// "https://vpn.example.com/*", or null if the extension may not run there.
export function sitePatternForUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const allowed =
    parsed.protocol === "https:" ||
    (parsed.protocol === "http:" && LOCAL_HOSTS.has(parsed.hostname));
  return allowed ? `${parsed.origin}/*` : null;
}

// Keeps only the granted patterns this extension acts on.
export function sitePatterns(origins) {
  return origins.filter((pattern) => SITE_PATTERN.test(pattern));
}

// Content script match patterns for a list of granted site patterns.
// "https://vpn.example.com/*" becomes "https://vpn.example.com/SAML20/SP/ACS*".
export function acsMatchesFor(origins) {
  return sitePatterns(origins).map((pattern) => {
    const [, scheme, host] = SITE_PATTERN.exec(pattern);
    return `${scheme}://${host}${ACS_PATH}*`;
  });
}

// Short text for a site pattern, to show in the popup.
export function describeSitePattern(pattern) {
  const match = SITE_PATTERN.exec(pattern);
  if (!match) return pattern;
  const [, scheme, host] = match;
  if (host === "*") return `All ${scheme.toUpperCase()} sites`;
  return scheme === "https" ? host : `${scheme}://${host}`;
}
