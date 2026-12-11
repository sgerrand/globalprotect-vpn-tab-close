import assert from "node:assert/strict";
import { test } from "node:test";

import {
  acsMatchesFor,
  describeSitePattern,
  sitePatternForUrl,
  sitePatterns,
} from "../src/sites.js";

test("sitePatternForUrl allows https sites and local http test pages", () => {
  assert.equal(
    sitePatternForUrl("https://vpn.example.com/SAML20/SP/ACS"),
    "https://vpn.example.com/*"
  );
  assert.equal(
    sitePatternForUrl("https://vpn.example.com:8443/x"),
    "https://vpn.example.com:8443/*"
  );
  assert.equal(
    sitePatternForUrl("http://localhost:8080/SAML20/SP/ACS/"),
    "http://localhost:8080/*"
  );
  assert.equal(sitePatternForUrl("http://127.0.0.1/"), "http://127.0.0.1/*");
});

test("sitePatternForUrl refuses other pages", () => {
  assert.equal(sitePatternForUrl("http://vpn.example.com/"), null);
  assert.equal(sitePatternForUrl("chrome://extensions/"), null);
  assert.equal(sitePatternForUrl("file:///tmp/page.html"), null);
  assert.equal(sitePatternForUrl("not a url"), null);
});

test("sitePatterns keeps only whole-site http(s) patterns", () => {
  assert.deepEqual(
    sitePatterns([
      "https://vpn.example.com/*",
      "https://*/*",
      "https://vpn.example.com/path/*",
      "<all_urls>",
    ]),
    ["https://vpn.example.com/*", "https://*/*"]
  );
});

test("acsMatchesFor limits each site to the SAML ACS path", () => {
  assert.deepEqual(
    acsMatchesFor([
      "https://vpn.example.com/*",
      "http://localhost:8080/*",
      "https://*/*",
      "<all_urls>",
    ]),
    [
      "https://vpn.example.com/SAML20/SP/ACS*",
      "http://localhost:8080/SAML20/SP/ACS*",
      "https://*/SAML20/SP/ACS*",
    ]
  );
  assert.deepEqual(acsMatchesFor([]), []);
});

test("describeSitePattern gives short names", () => {
  assert.equal(describeSitePattern("https://vpn.example.com/*"), "vpn.example.com");
  assert.equal(describeSitePattern("http://localhost:8080/*"), "http://localhost:8080");
  assert.equal(describeSitePattern("https://*/*"), "All HTTPS sites");
  assert.equal(describeSitePattern("<all_urls>"), "<all_urls>");
});
