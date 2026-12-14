import assert from "node:assert/strict";
import { test } from "node:test";

import { findLeaks, isFakeCookie } from "../scripts/check-leaks.js";

// Built from pieces so this file never holds a cookie tag or payload itself,
// which would make the leak check fail on its own test.
const OPEN = "<prelogin-" + "cookie>";
const CLOSE = "</prelogin-" + "cookie>";

function xml(cookie) {
  return (
    '<?xml version="1.0" encoding="UTF-8" ?><prelogin-response>' +
    "<saml-auth-status>1</saml-auth-status>" +
    OPEN + cookie + CLOSE +
    "<saml-username>user@example.com</saml-username></prelogin-response>"
  );
}

function callback(cookie) {
  return "globalprotectcallback:" + btoa(xml(cookie));
}

function page(cookie) {
  return [
    "<html><head>",
    `<meta http-equiv="refresh" content="0; URL=${callback(cookie)}">`,
    "</head><body>",
    `<a href="${callback(cookie)}">Open GlobalProtect</a>`,
    "</body></html>",
  ].join("\n");
}

test("isFakeCookie accepts empty and FAKE cookies only", () => {
  assert.equal(isFakeCookie(""), true);
  assert.equal(isFakeCookie("  "), true);
  assert.equal(isFakeCookie("FAKE"), true);
  assert.equal(isFakeCookie("FAKE-COOKIE-FOR-TESTING"), true);
  assert.equal(isFakeCookie("Zm9vYmFy0123456789"), false);
  assert.equal(isFakeCookie("fake"), false);
});

test("findLeaks finds a real cookie inside a callback payload", () => {
  assert.deepEqual(findLeaks(page("Zm9vYmFy0123456789")), [2, 4]);
});

test("findLeaks ignores fake and empty cookies", () => {
  assert.deepEqual(findLeaks(page("FAKE-COOKIE-FOR-TESTING")), []);
  assert.deepEqual(findLeaks(page("FAKE")), []);
  assert.deepEqual(findLeaks(page("")), []);
});

test("findLeaks finds a real cookie in plain XML", () => {
  assert.deepEqual(findLeaks("one\n" + xml("Zm9vYmFy0123456789")), [2]);
  assert.deepEqual(findLeaks(xml("FAKE")), []);
});

test("findLeaks finds a cookie tag that spans lines", () => {
  assert.deepEqual(findLeaks(`${OPEN}\nZm9vYmFy0123456789\n${CLOSE}`), [1]);
});

test("findLeaks ignores text that is not a payload", () => {
  assert.deepEqual(findLeaks("globalprotectcallback:"), []);
  assert.deepEqual(findLeaks("globalprotectcallback:<base64>"), []);
  assert.deepEqual(findLeaks("globalprotectcallback:bm90IGEgcGF5bG9hZCBhdCBhbGw="), []);
  assert.deepEqual(findLeaks(""), []);
});
