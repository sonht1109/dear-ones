import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { ENTRY_FIELDS } from "../lib/entry-fields.ts";
import { isRecipientPage, pickLanguage } from "./config.ts";
import { ERRORS_VI } from "./errors.ts";

const locales = new URL("../../locales/", import.meta.url);
const read = (language, file) => JSON.parse(readFileSync(new URL(`${language}/${file}`, locales), "utf8"));

function flatten(value, path = "") {
  if (typeof value === "string") return { [path]: value };
  return Object.assign({}, ...Object.entries(value).map(([k, v]) => flatten(v, path ? `${path}.${k}` : k)));
}

/** The names of the values and tags in a text, for example "{name}" and "<link>". */
function placeholders(text) {
  return [...new Set([...text.matchAll(/\{(\w+)|<(\w+)>/g)].map((m) => m[1] ?? `<${m[2]}>`))].sort();
}

test("both languages have the same texts and values", () => {
  const files = readdirSync(new URL("en/", locales)).sort();
  assert.deepEqual(readdirSync(new URL("vi/", locales)).sort(), files);
  for (const file of files) {
    const en = flatten(read("en", file));
    const vi = flatten(read("vi", file));
    assert.deepEqual(Object.keys(vi).sort(), Object.keys(en).sort(), file);
    for (const key of Object.keys(en)) {
      assert.ok(en[key].trim() && vi[key].trim(), `${file}: ${key} is empty`);
      // A Vietnamese text has no plural forms, so compare only the names.
      const names = placeholders(en[key].replace(/\b(one|other|=\d+) \{[^{}]*\}/g, ""));
      assert.deepEqual(placeholders(vi[key].replace(/\b(one|other|=\d+) \{[^{}]*\}/g, "")), names, `${file}: ${key}`);
    }
  }
});

test("each entry field has a label and a placeholder", () => {
  const texts = flatten(read("en", "entries.json"));
  for (const [type, fields] of Object.entries(ENTRY_FIELDS)) {
    for (const key of Object.keys(fields)) {
      assert.ok(texts[`fields.${type}.${key}.label`] && texts[`fields.${type}.${key}.placeholder`], `${type}.${key}`);
    }
  }
});

test("each error code of the server has a Vietnamese text", (t) => {
  const api = new URL("../../../api/internal/", import.meta.url);
  let files;
  try {
    files = readdirSync(api, { recursive: true });
  } catch {
    return t.skip("the server code is not here");
  }
  const codes = files
    .filter((f) => f.endsWith(".go") && !f.endsWith("_test.go"))
    .flatMap((f) => [...readFileSync(new URL(f, api), "utf8").matchAll(/(?:apierr\.|= )New\([\w.]+,\s*"(\w+)"/g)].map((m) => m[1]));
  assert.ok(codes.length > 50);
  assert.deepEqual([...new Set(codes)].filter((c) => !ERRORS_VI[c]), []);
});

test("the saved language has priority over the browser", () => {
  assert.equal(pickLanguage("en", "vi-VN,vi;q=0.9"), "en");
  assert.equal(pickLanguage(undefined, "vi-VN,vi;q=0.9,en;q=0.8"), "vi");
  assert.equal(pickLanguage("xx", "fr-FR,en;q=0.8"), "en");
  assert.equal(pickLanguage(undefined, null), "en");
});

test("the account language does not change the pages of recipients", () => {
  for (const path of ["/portal/abc", "/access", "/access/confirm", "/abort"]) assert.equal(isRecipientPage(path), true, path);
  for (const path of ["/", "/login", "/dashboard", "/checkin", "/vaults/portal", "/accessible"]) assert.equal(isRecipientPage(path), false, path);
});
