import test from "node:test";
import assert from "node:assert/strict";
import { accentPalette, contrast } from "./branding.ts";

test("each accent color stays readable in both themes", () => {
  for (const hex of ["#3b82f6", "#ffff00", "#000000", "#ffffff", "#ff8800", "#808080", "#0f6b43"]) {
    const { light, dark } = accentPalette(hex);
    assert.ok(contrast(light.primary, "#ffffff") >= 4.5, `${hex} on the light surface`);
    assert.ok(contrast(dark.primary, "#17211b") >= 4.5, `${hex} on the dark surface`);
    for (const colors of [light, dark]) {
      assert.ok(contrast(colors.primary, colors["primary-foreground"]) >= 4.5, `${hex} button text`);
      assert.ok(contrast(colors.shell, "#ffffff") >= 7, `${hex} sidebar text`);
    }
  }
});

test("a readable accent color does not change in the light theme", () => {
  assert.equal(accentPalette("#0f6b43").light.primary, "#0f6b43");
});
