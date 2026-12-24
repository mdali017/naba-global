import { expect, it } from "vitest";
import bn from "./bn.json";
import en from "./en.json";

type Messages = { [key: string]: string | Messages };

function flatten(messages: Messages, prefix = ""): Record<string, string> {
  return Object.fromEntries(
    Object.entries(messages).flatMap(([key, value]) =>
      typeof value === "string"
        ? [[prefix + key, value]]
        : Object.entries(flatten(value, `${prefix}${key}.`)),
    ),
  );
}

const english = flatten(en);
const bangla = flatten(bn);
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)/g)].map((m) => m[1]).sort();

it("has every key in both languages", () => {
  expect(Object.keys(bangla).sort()).toEqual(Object.keys(english).sort());
});

it("keeps the same placeholders in both languages", () => {
  for (const [key, text] of Object.entries(english)) {
    expect(placeholders(bangla[key] ?? ""), key).toEqual(placeholders(text));
  }
});

it("has Bangla text for every Bangla string", () => {
  for (const [key, text] of Object.entries(bangla)) expect(text, key).toMatch(/[\u0980-\u09ff]/);
});
