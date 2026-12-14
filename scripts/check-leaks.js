// Fails if the repo holds what looks like a real GlobalProtect sign-in cookie.
//
// A page saved from a real sign-in has a globalprotectcallback: link. Its
// base64 payload holds a live prelogin cookie and the user's email. Test pages
// must use fake cookies that start with "FAKE".
//
//   bun run check:leaks            # files git tracks, plus new files it doesn't ignore
//   bun run check:leaks --history  # every commit as well
//
// It prints where it found a cookie, never the cookie itself: CI logs are public.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const CALLBACK = /globalprotectcallback:([A-Za-z0-9+/]{16,}={0,2})/g;
const COOKIE = /<prelogin-cookie>([^<]*)<\/prelogin-cookie>/g;

export function isFakeCookie(value) {
  const cookie = value.trim();
  return cookie === "" || cookie.startsWith("FAKE");
}

function hasRealCookie(text) {
  for (const match of text.matchAll(COOKIE)) {
    if (!isFakeCookie(match[1])) return true;
  }
  return false;
}

function lineAt(text, index) {
  return text.slice(0, index).split("\n").length;
}

/** Returns the line numbers (from 1) in `text` that hold a real cookie. */
export function findLeaks(text) {
  const lines = new Set();
  for (const match of text.matchAll(COOKIE)) {
    if (!isFakeCookie(match[1])) lines.add(lineAt(text, match.index));
  }
  for (const match of text.matchAll(CALLBACK)) {
    const xml = Buffer.from(match[1], "base64").toString("utf8");
    if (hasRealCookie(xml)) lines.add(lineAt(text, match.index));
  }
  return [...lines].sort((a, b) => a - b);
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 30 });
}

function scanFiles() {
  const found = [];
  const files = git("ls-files", "-z", "--cached", "--others", "--exclude-standard");
  for (const file of new Set(files.split("\0").filter(Boolean))) {
    let content;
    try {
      content = readFileSync(file);
    } catch {
      continue; // deleted but not yet staged
    }
    if (content.includes(0)) continue; // binary
    for (const line of findLeaks(content.toString("utf8"))) {
      found.push(`${file}:${line}`);
    }
  }
  return found;
}

function scanHistory() {
  // -m shows changes made in merge commits too.
  const log = git("log", "--all", "-m", "-p", "--no-color", "--format=%x00%H");
  const found = new Set();
  for (const entry of log.split("\0").filter(Boolean)) {
    const newline = entry.indexOf("\n");
    const commit = entry.slice(0, newline === -1 ? undefined : newline);
    if (findLeaks(entry).length > 0) found.add(`commit ${commit}`);
  }
  return [...found];
}

function main(args) {
  const found = scanFiles();
  if (args.includes("--history")) found.push(...scanHistory());

  if (found.length === 0) {
    console.log("No real sign-in cookies found.");
    return 0;
  }
  console.error("Found what looks like a real GlobalProtect sign-in cookie in:");
  for (const place of found) console.error(`  ${place}`);
  console.error(
    "\nRemove it. Test pages must use a fake cookie that starts with FAKE." +
      "\nIf it was pushed, sign out of the VPN so that session ends."
  );
  return 1;
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
