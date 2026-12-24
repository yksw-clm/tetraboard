import { pieces } from "@tetraboard/shogi-ui/assets";
import { afterEach, expect, test } from "vitest";
import { commands } from "vitest/browser";
import { recoverImages, type ImageTrouble } from "./recovery";

declare module "vitest/browser" {
  interface BrowserCommands {
    failRequests(glob: string, times: number): Promise<void>;
    requestCount(glob: string): Promise<number>;
    stopFailing(glob: string): Promise<void>;
  }
}

const delays = [25, 30, 40];
const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();
});

async function diagram(id: string, failures: number, count = 1, optional = false) {
  const url = new URL(pieces, location.href);
  url.searchParams.set("t", id);
  await commands.failRequests(url.href, failures);
  cleanups.push(() => commands.stopFailing(url.href));
  const container = document.createElement("div");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  container.appendChild(svg);
  document.body.appendChild(container);
  cleanups.push(() => {
    container.parentNode?.removeChild(container);
  });
  const changes: ImageTrouble[] = [];
  const images = Array.from({ length: count }, () => {
    const image = document.createElementNS(svg.namespaceURI, "image") as SVGImageElement;
    image.setAttribute("width", "20");
    image.setAttribute("height", "20");
    return image;
  });
  return {
    images,
    changes,
    url: url.href,
    requestCount: () => commands.requestCount(url.href),
    attach() {
      cleanups.push(
        recoverImages({
          delays,
          onChange: (state) => changes.push(state),
          optional: () => optional,
        })(container),
      );
    },
    insert() {
      for (const image of images) {
        image.setAttribute("href", url.href);
        svg.appendChild(image);
      }
    },
  };
}

async function expectRecovered(images: SVGImageElement[]) {
  await expect
    .poll(() => images.every((image) => !image.hasAttribute("data-image-failed")))
    .toBe(true);
  for (const image of images) {
    expect(image.style.visibility).toBe("");
    const decodable = image as SVGImageElement & { decode: () => Promise<void> };
    await expect(decodable.decode()).resolves.toBeUndefined();
  }
}

test("同じ URL の駒を 1 回ずつ読み直してすべて戻す", async () => {
  const board = await diagram("shared", 2, 3);
  const hidden = new Promise<string>((resolve) => {
    const image = board.images[0];
    image.addEventListener("error", () => resolve(image.style.visibility), { once: true });
  });
  board.insert();
  board.attach();
  expect(await hidden).toBe("hidden");
  await expect.poll(() => board.changes[0]).toBe("loading");
  await expectRecovered(board.images);
  expect(board.changes).toEqual(["loading", "none"]);
  expect(await board.requestCount()).toBe(3);

  const healthy = await diagram("healthy", 0);
  healthy.insert();
  healthy.attach();
  await expectRecovered(healthy.images);
  expect(await healthy.requestCount()).toBe(1);
  expect(healthy.changes).toEqual([]);
});

test("失敗が続くと止まり、オンラインに戻ると読み直す", async () => {
  const board = await diagram("online", 4);
  board.attach();
  board.insert();
  await expect.poll(() => board.changes).toEqual(["loading", "failed"]);
  expect(board.images[0].style.visibility).toBe("hidden");
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(await board.requestCount()).toBe(4);
  window.dispatchEvent(new Event("online"));
  await expectRecovered(board.images);
  expect(board.changes).toEqual(["loading", "failed", "loading", "none"]);
  expect(await board.requestCount()).toBe(5);
});

test("取り付ける前に失敗した絵も読み直す", async () => {
  const board = await diagram("before-attach", 1);
  const error = new Promise<void>((resolve) => {
    board.images[0].addEventListener("error", () => resolve(), { once: true });
  });
  board.insert();
  await error;
  board.attach();
  await expect.poll(() => board.changes[0]).toBe("loading");
  await expectRecovered(board.images);
  expect(await board.requestCount()).toBe(2);
});

test("盤の絵だけが失敗しても知らせず、隠してから読み直す", async () => {
  const board = await diagram("optional", 2, 1, true);
  const error = new Promise<void>((resolve) => {
    board.images[0].addEventListener("error", () => resolve(), { once: true });
  });
  board.attach();
  board.insert();
  await error;
  expect(board.images[0].style.visibility).toBe("hidden");
  await expectRecovered(board.images);
  expect(board.changes).toEqual([]);
  expect(await board.requestCount()).toBe(3);
});

test("隠していた駒が盤から消えたら、知らせを外す", async () => {
  const board = await diagram("removed", 10);
  board.attach();
  board.insert();
  await expect.poll(() => board.changes).toEqual(["loading", "failed"]);
  board.images[0].remove();
  await expect.poll(() => board.changes).toEqual(["loading", "failed", "none"]);
});
