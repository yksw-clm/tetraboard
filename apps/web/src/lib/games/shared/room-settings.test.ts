import { expect, test } from "vitest";
import { defaultSettings } from "@tetraboard/four-shogi/settings";
import { settingsChange } from "./room-settings";

const timeControl = { mainMs: 180_000, byoyomiMs: 10_000 };

test("モードと持ち時間は変わった項目だけを知らせる", () => {
  expect(
    settingsChange("four-shogi", defaultSettings, { ...defaultSettings, timeControl }),
  ).toEqual({
    text: "持ち時間が 3分＋10秒 に変わりました。",
    changedKeys: ["time"],
  });
  const doubles = { ...defaultSettings, mode: "doubles" };
  expect(settingsChange("four-shogi", defaultSettings, doubles)).toEqual({
    text: "モードがダブルスに変わりました。",
    changedKeys: ["mode"],
  });
  expect(settingsChange("four-shogi", defaultSettings, { ...doubles, timeControl })).toEqual({
    text: "モードと持ち時間が変わりました。",
    changedKeys: ["mode", "time"],
  });
});

test("三人攻撃禁止の変更と、順序や不要な項目だけが異なる場合を区別する", () => {
  const allowed = { ...defaultSettings, threePlayerAttackProhibited: false };
  expect(settingsChange("four-shogi", defaultSettings, allowed)).toEqual({
    text: "三人攻撃禁止がなしに変わりました。",
    changedKeys: ["threePlayerAttack"],
  });
  expect(settingsChange("four-shogi", allowed, defaultSettings)).toEqual({
    text: "三人攻撃禁止がありに変わりました。",
    changedKeys: ["threePlayerAttack"],
  });
  expect(
    settingsChange("four-shogi", defaultSettings, {
      timeControl: defaultSettings.timeControl,
      threePlayerAttackProhibited: true,
      mode: "singles",
      unused: true,
    }),
  ).toBeUndefined();
});
