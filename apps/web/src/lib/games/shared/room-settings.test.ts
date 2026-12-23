import { expect, test } from "vitest";
import { defaultSettings } from "@tetraboard/four-shogi/settings";
import { settingsChange } from "./room-settings";

const timeControl = { mainMs: 180_000, byoyomiMs: 10_000 };

test("モードと持ち時間は変わった項目だけを知らせる", () => {
  expect(
    settingsChange("four-shogi", defaultSettings, { ...defaultSettings, timeControl }),
  ).toEqual({
    text: "持ち時間が 3分＋10秒 に変わりました。",
    modeChanged: false,
    timeChanged: true,
  });
  const doubles = { ...defaultSettings, mode: "doubles" };
  expect(settingsChange("four-shogi", defaultSettings, doubles)).toEqual({
    text: "モードがダブルスに変わりました。",
    modeChanged: true,
    timeChanged: false,
  });
  expect(settingsChange("four-shogi", defaultSettings, { ...doubles, timeControl })).toEqual({
    text: "モードと持ち時間が変わりました。",
    modeChanged: true,
    timeChanged: true,
  });
});

test("ゲーム固有のルールの変更と、順序や不要な項目だけが異なる場合を区別する", () => {
  expect(
    settingsChange("four-shogi", defaultSettings, {
      ...defaultSettings,
      threePlayerAttackProhibited: false,
    }),
  ).toEqual({ text: "ルールが変わりました。", modeChanged: false, timeChanged: false });
  expect(
    settingsChange("four-shogi", defaultSettings, {
      timeControl: defaultSettings.timeControl,
      threePlayerAttackProhibited: true,
      mode: "singles",
      unused: true,
    }),
  ).toBeUndefined();
});
