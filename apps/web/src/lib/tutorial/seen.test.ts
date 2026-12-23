import { afterEach, expect, test, vi } from "vitest";
import { hasSeenTutorial, markTutorialSeen } from "./seen";

afterEach(() => vi.unstubAllGlobals());

test("新旧の見た印を読み、新しいキーに印を書く", () => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key),
    setItem: values.set.bind(values),
  });
  expect(hasSeenTutorial()).toBe(false);
  values.set("tetraboard:four-shogi-tutorial:seen", "1");
  expect(hasSeenTutorial()).toBe(true);
  values.clear();
  markTutorialSeen();
  expect(values.get("tetraboard:tutorial:four-shogi")).toBe("seen");
  expect(hasSeenTutorial()).toBe(true);
});

test("ストレージが使えないときはタブ内で覚える", async () => {
  vi.resetModules();
  const tutorial = await import("./seen");
  vi.stubGlobal("localStorage", {
    getItem() {
      throw new Error("storage");
    },
    setItem() {
      throw new Error("storage");
    },
  });
  expect(tutorial.hasSeenTutorial()).toBe(false);
  tutorial.markTutorialSeen();
  expect(tutorial.hasSeenTutorial()).toBe(true);
});
