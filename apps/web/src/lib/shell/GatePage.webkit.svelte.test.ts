import { expect, test } from "vitest";
import { leavePage, ownerPage, unavailablePage } from "../../../../gate/src/html.ts";

test("門番の案 A の画面が小さい画面でも横にはみ出さない", async () => {
  const frame = document.createElement("iframe");
  frame.title = "門番の画面";
  frame.style.border = "0";
  document.body.appendChild(frame);
  const until = "午前 5 時ごろ";
  const pages = [
    unavailablePage("maintenance", until),
    unavailablePage("stage2", until),
    ownerPage(true),
    leavePage(),
  ];
  try {
    for (const [width, height] of [
      [390, 664],
      [375, 548],
      [1024, 768],
      [1280, 800],
    ] as const) {
      frame.width = String(width);
      frame.height = String(height);
      for (const html of pages) {
        await new Promise<void>((resolve) => {
          frame.addEventListener("load", () => resolve(), { once: true });
          frame.srcdoc = html;
        });
        const doc = frame.contentDocument!;
        const card = doc.querySelector("main")!;
        expect(doc.documentElement.clientWidth).toBe(width);
        expect(doc.documentElement.scrollWidth).toBe(width);
        expect(card.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        expect(card.querySelectorAll(".brand svg")).toHaveLength(3);
      }
    }
  } finally {
    frame.remove();
  }
});
