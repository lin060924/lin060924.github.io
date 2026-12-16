import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { ROOT_DIR } from "./helpers.mjs";

const TEXT_EXTENSIONS = new Set([
  ".html",
  ".css",
  ".js",
  ".mjs",
  ".json",
  ".md",
  ".svg",
  ".txt",
]);

function collectFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, out);
    } else if (entry.isFile()) {
      const rel = path.relative(ROOT_DIR, full).replace(/\\/g, "/");
      if (rel === "tests/privacy.test.mjs") continue;
      if (entry.name.endsWith(".local.json") || entry.name.endsWith(".local.js")) continue;
      if (TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase()) || entry.name === ".gitignore") {
        out.push({ rel, full });
      }
    }
  }
  return out;
}

test("test_no_private_info_in_tracked_files", () => {
  const forbidden = [
    "@" + "qq.com",
    "@" + "gmail.com",
    "c:\\" + "users",
    "c:/" + "users",
    "file:///" + "c:/",
  ];

  const localPrivacyPath = path.join(ROOT_DIR, "privacy.local.json");
  if (fs.existsSync(localPrivacyPath)) {
    const parsed = JSON.parse(fs.readFileSync(localPrivacyPath, "utf8"));
    if (Array.isArray(parsed.blocklist)) {
      for (const word of parsed.blocklist) {
        if (typeof word === "string" && word.trim()) {
          forbidden.push(word.trim().toLowerCase());
        }
      }
    }
  }

  const files = collectFiles(ROOT_DIR);
  assert.ok(files.length > 0, "Expected scanned files in project");

  for (const { rel, full } of files) {
    const content = fs.readFileSync(full, "utf8").toLowerCase();
    for (const pattern of forbidden) {
      assert.equal(
        content.includes(pattern),
        false,
        `Privacy leak detected in ${rel}: matched forbidden pattern`
      );
    }
  }
});
