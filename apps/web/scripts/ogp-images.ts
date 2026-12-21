import { mkdir, readFile, writeFile } from "node:fs/promises";
import { webkit } from "playwright";
import { lobbyGames } from "../src/lib/lobby/catalog.ts";
import {
  ogpHeight,
  ogpImageExtension,
  ogpImageVersion,
  ogpWidth,
} from "../src/lib/shell/page-meta.ts";

const origin = "http://localhost:5173";
const output = new URL("../static/ogp/", import.meta.url);
const pageMetaFile = new URL("../src/lib/shell/page-meta.ts", import.meta.url);
const imageIds = [...lobbyGames.map(({ id }) => id), "tetraboard"];
const maxPngSize = 300_000;

const browser = await webkit.launch();
try {
  const page = await browser.newPage({
    viewport: { width: ogpWidth, height: ogpHeight },
    deviceScaleFactor: 1,
  });
  const captures = [];
  for (const id of imageIds) {
    const url = `${origin}/dev/ogp/${id}`;
    const response = await page.goto(url, { waitUntil: "load" });
    if (!response?.ok()) throw new Error(`${url}: HTTP ${response?.status()}`);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const card = page.locator("main.card");
    captures.push({
      id,
      png: await card.screenshot({ type: "png" }),
      jpg: await card.screenshot({ type: "jpeg", quality: 90 }),
    });
  }
  const format = captures.some(({ png }) => png.byteLength > maxPngSize) ? "jpg" : "png";
  if (format !== ogpImageExtension) {
    throw new Error(
      `画像の形式は ${format} です。page-meta.ts の拡張子を更新してから撮り直してください。`,
    );
  }

  await mkdir(output, { recursive: true });
  let changed = 0;
  for (const { id, [format]: bytes } of captures) {
    const name = `${id}.${format}`;
    const file = new URL(name, output);
    const before = await readFile(file).catch(() => undefined);
    if (!before?.equals(bytes)) changed++;
    await writeFile(file, bytes);
    console.log(`${name}: ${bytes.byteLength} B`);
  }
  // SNS は画像を URL でキャッシュする。中身が変わったら版の値を上げ、新しい URL にする（ADR 0076）。
  if (changed > 0) {
    const next = ogpImageVersion + 1;
    const source = await readFile(pageMetaFile, "utf8");
    const pattern = /export const ogpImageVersion = \d+;/;
    if (!pattern.test(source))
      throw new Error("page-meta.ts の ogpImageVersion が見つかりません。");
    await writeFile(
      pageMetaFile,
      source.replace(pattern, `export const ogpImageVersion = ${next};`),
    );
    console.log(`${changed} 枚が変わったので、ogpImageVersion を ${next} に上げました。`);
  }
} finally {
  await browser.close();
}
