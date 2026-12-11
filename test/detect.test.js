import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

// detect.js is a classic content script, not a module. Run it in a sandbox
// and read the functions it declares.
const source = readFileSync(new URL("../src/detect.js", import.meta.url), "utf8");
const gp = vm.createContext({ atob });
vm.runInContext(source, gp);
// Running it twice must not throw: the extension may inject it again.
vm.runInContext(source, gp);

const callback = (xml) =>
  "globalprotectcallback:" + Buffer.from(xml).toString("base64");

const samlPayload = (status) =>
  `<html><!-- <saml-auth-status>${status}</saml-auth-status>` +
  "<prelogin-cookie>FAKE</prelogin-cookie>" +
  "<saml-username>user@example.com</saml-username><saml-slo>no</saml-slo>" +
  "<saml-SessionNotOnOrAfter></saml-SessionNotOnOrAfter> --></html>";

// Just enough of a Document for gpFindCallbackUrl.
function fakeDocument({ links = [], metas = [] }) {
  const element = (attrs) => ({ getAttribute: (name) => attrs[name] ?? null });
  return {
    querySelector: (selector) => {
      assert.match(selector, /^a\[href\^=/);
      const href = links.find((h) => h.startsWith("globalprotectcallback:"));
      return href ? element({ href }) : null;
    },
    querySelectorAll: (selector) => {
      assert.match(selector, /^meta\[http-equiv="refresh" i\]$/);
      return metas.map((content) => element({ content }));
    },
  };
}

test("gpCallbackSucceeded accepts a successful SAML callback", () => {
  assert.equal(gp.gpCallbackSucceeded(callback(samlPayload(1))), true);
});

test("gpCallbackSucceeded rejects failed or unknown SAML status", () => {
  assert.equal(gp.gpCallbackSucceeded(callback(samlPayload(0))), false);
  assert.equal(gp.gpCallbackSucceeded(callback(samlPayload(-1))), false);
  assert.equal(gp.gpCallbackSucceeded(callback(samlPayload(""))), false);
  assert.equal(gp.gpCallbackSucceeded(callback("<html></html>")), false);
});

test("gpCallbackSucceeded rejects input that is not a base64 GP callback", () => {
  assert.equal(gp.gpCallbackSucceeded(null), false);
  assert.equal(gp.gpCallbackSucceeded(undefined), false);
  assert.equal(gp.gpCallbackSucceeded(""), false);
  assert.equal(gp.gpCallbackSucceeded("https://example.com/"), false);
  assert.equal(gp.gpCallbackSucceeded("globalprotectcallback:not base64!"), false);
  assert.equal(
    gp.gpCallbackSucceeded("globalprotectcallback:cas-as=1&un=user@example.com"),
    false
  );
});

test("gpRefreshTarget reads the URL from a meta refresh value", () => {
  assert.equal(gp.gpRefreshTarget("0; URL=globalprotectcallback:abc=="), "globalprotectcallback:abc==");
  assert.equal(gp.gpRefreshTarget("0;url='globalprotectcallback:abc'"), "globalprotectcallback:abc");
  assert.equal(gp.gpRefreshTarget("5"), null);
  assert.equal(gp.gpRefreshTarget(null), null);
});

test("gpFindCallbackUrl prefers the link, then the meta refresh", () => {
  const ok = callback(samlPayload(1));
  assert.equal(gp.gpFindCallbackUrl(fakeDocument({ links: [ok] })), ok);
  assert.equal(gp.gpFindCallbackUrl(fakeDocument({ metas: [`0; URL=${ok}`] })), ok);
  assert.equal(
    gp.gpFindCallbackUrl(fakeDocument({ metas: ["0; URL=https://example.com/"] })),
    null
  );
  assert.equal(gp.gpFindCallbackUrl(fakeDocument({})), null);
});
