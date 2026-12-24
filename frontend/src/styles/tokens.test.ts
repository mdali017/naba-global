import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");

function readTokens(selector: string) {
  const block = css.split(`${selector} {`)[1]?.split("}")[0] ?? "";
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/g)].map((match) => [match[1], match[2]]),
  );
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const textPairs = [
  ["text", "background"],
  ["text", "surface"],
  ["text", "surface-hover"],
  ["text", "neutral-soft"],
  ["muted", "background"],
  ["muted", "surface"],
  ["muted", "surface-hover"],
  ["primary", "surface"],
  ["on-primary", "primary"],
  ["on-primary", "primary-hover"],
  ["success", "success-soft"],
  ["warning", "warning-soft"],
  ["danger", "danger-soft"],
  ["danger", "surface"],
  ["info", "info-soft"],
  ["sidebar-text", "sidebar-hover"],
  ["sidebar-muted", "sidebar"],
  ["sidebar-muted", "sidebar-hover"],
];

const themes = { light: readTokens(":root"), dark: readTokens(':root[data-theme="dark"]') };

describe.each(Object.entries(themes))("%s theme", (_name, tokens) => {
  it.each(textPairs)("%s on %s is readable", (text, background) => {
    expect(contrast(tokens[text], tokens[background])).toBeGreaterThanOrEqual(4.5);
  });
});

it("draws form fields with a visible outline", () => {
  for (const tokens of Object.values(themes)) {
    expect(contrast(tokens["field-border"], tokens.surface)).toBeGreaterThanOrEqual(3);
  }
});

it("defines the same tokens in both themes", () => {
  expect(Object.keys(themes.dark)).toEqual(Object.keys(themes.light));
});
