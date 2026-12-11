// Detects a successful GlobalProtect SAML sign-in page.
//
// Loaded as a classic content script, before content.js. It can be injected
// more than once into the same page, so it only uses `var` and function
// declarations: `const`, `let` and `class` would throw on the second run.
//
// The success page hands the sign-in result to the GlobalProtect app through a
// `globalprotectcallback:<base64>` link. The base64 part decodes to XML that
// holds <saml-auth-status>1</saml-auth-status> on success. It also holds the
// prelogin cookie, so never log, store or send the decoded payload.

/* exported gpRefreshTarget, gpFindCallbackUrl, gpCallbackSucceeded */

var GP_CALLBACK_SCHEME = "globalprotectcallback:";

// Returns the URL from a meta refresh `content` value such as
// "0; URL=globalprotectcallback:...", or null.
function gpRefreshTarget(content) {
  var match = /url\s*=\s*['"]?([^'"\s]+)/i.exec(content || "");
  return match ? match[1] : null;
}

// Returns the page's globalprotectcallback: URL, or null.
function gpFindCallbackUrl(doc) {
  var link = doc.querySelector('a[href^="' + GP_CALLBACK_SCHEME + '"]');
  if (link) return link.getAttribute("href");

  var metas = doc.querySelectorAll('meta[http-equiv="refresh" i]');
  for (var i = 0; i < metas.length; i++) {
    var target = gpRefreshTarget(metas[i].getAttribute("content"));
    if (target && target.startsWith(GP_CALLBACK_SCHEME)) return target;
  }
  return null;
}

// True only when the callback reports a successful SAML sign-in.
function gpCallbackSucceeded(url) {
  if (typeof url !== "string" || !url.startsWith(GP_CALLBACK_SCHEME)) {
    return false;
  }
  var payload;
  try {
    payload = atob(url.slice(GP_CALLBACK_SCHEME.length));
  } catch (_) {
    // Not base64, so not a format we know. Leave the tab alone.
    return false;
  }
  return /<saml-auth-status>\s*1\s*<\/saml-auth-status>/.test(payload);
}
