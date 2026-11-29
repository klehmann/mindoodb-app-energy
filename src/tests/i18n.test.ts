import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { APP_LOCALES, detectLocale, matchLocale, messages, toBcp47 } from "@/i18n";
import { primeLocale } from "@/app/primeLocale";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(path, value);
    else for (const [k, v] of flatten(value, path)) out.set(k, v);
  }
  return out;
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
const english = flatten(messages.en as Tree);

describe("locale parity", () => {
  it("offers every language Haven offers", () => {
    expect([...APP_LOCALES].sort()).toEqual(["de", "en", "es", "fr", "it", "nb", "nl", "pl"]);
    expect(Object.keys(messages).sort()).toEqual([...APP_LOCALES].sort());
  });

  for (const locale of APP_LOCALES) {
    describe(locale, () => {
      const table = flatten(messages[locale] as Tree);
      it("has exactly the English keys", () => {
        expect([...table.keys()].sort()).toEqual([...english.keys()].sort());
      });
      it("has no empty texts", () => {
        expect([...table].filter(([, text]) => !text.trim()).map(([key]) => key)).toEqual([]);
      });
      it("keeps the English {placeholders}", () => {
        const mismatched = [...english]
          .filter(([key, text]) => placeholders(table.get(key) ?? "").join() !== placeholders(text).join())
          .map(([key]) => key);
        expect(mismatched).toEqual([]);
      });
    });
  }

  it("uses a no-break space before French : ; ? ! and inside « »", () => {
    const bad = [...flatten(messages.fr as Tree)].filter(([, text]) => / [:;?!»]|« /.test(text)).map(([key]) => key);
    expect(bad).toEqual([]);
  });

  it("does the same in the French texts of haven-app.json", () => {
    const found: string[] = [];
    const walk = (value: unknown, path: string) => {
      if (value && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) {
          if (key === "fr" && typeof child === "string" && / [:;?!»]|« /.test(child)) found.push(path);
          else if (key === "fr" && Array.isArray(child)) child.forEach((text, index) => / [:;?!»]|« /.test(text) && found.push(`${path}[${index}]`));
          else walk(child, `${path}.${key}`);
        }
      }
    };
    walk(JSON.parse(readFileSync(resolve(process.cwd(), "public/haven-app.json"), "utf8")), "");
    expect(found).toEqual([]);
  });
});

describe("locale selection", () => {
  it("maps tags by their primary subtag", () => {
    expect(matchLocale("de-AT")).toBe("de");
    expect(matchLocale("no")).toBe("nb");
    expect(matchLocale("nn-NO")).toBe("nb");
    expect(matchLocale("pt-BR")).toBeNull();
    expect(detectLocale({ explicit: "pt-BR" })).toBe("en");
    expect(toBcp47("nb")).toBe("nb-NO");
  });

  it("gives the date picker localized names and the local date order", () => {
    const de = primeLocale("de-DE", messages.de.datepicker);
    expect(de.monthNames[0]).toBe("Januar");
    expect(de.dateFormat).toBe("dd.mm.yy");
    expect(de.firstDayOfWeek).toBe(1);
    const us = primeLocale("en-US", messages.en.datepicker);
    expect(us.dateFormat).toBe("mm/dd/yy");
    expect(us.dayNames[0]).toBe("Sunday");
    expect(us.firstDayOfWeek).toBe(0);
  });
});
