import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { settingsKey } from "#lib/settings/read.ts";
import { soundPlayer } from "#lib/sound/player.ts";
import SettingsPage from "./+page.svelte";

const data = {
  account: { state: "none" } as const,
  suspension: null,
  availableProviders: [],
  premiumSummary: null,
  appearance: { shogi: "standard", reversi: "standard", gomoku: "standard" },
  premium: false,
  canSave: false,
  portalAvailable: false,
  offered: false,
  suspended: false,
};

function saved(value: string | null) {
  if (value === null) localStorage.removeItem(settingsKey);
  else localStorage.setItem(settingsKey, value);
  window.dispatchEvent(
    new StorageEvent("storage", {
      key: settingsKey,
      newValue: value,
      storageArea: localStorage,
    }),
  );
}

beforeEach(() => {
  vi.spyOn(soundPlayer, "prepare").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  saved(null);
});

test("読めない保存値は中になり、大を選ぶと保存して試し聞きする", async () => {
  saved("壊れた値");
  const preview = vi.spyOn(soundPlayer, "preview").mockImplementation(() => {});
  const screen = await render(SettingsPage, { data, params: {}, form: null });
  expect(soundPlayer.prepare).toHaveBeenCalledOnce();
  await expect.element(screen.getByRole("radio", { name: "中" })).toBeChecked();
  await screen.getByRole("radio", { name: "大" }).click();
  expect(localStorage.getItem(settingsKey)).toBe('{"sound":"high"}');
  expect(preview).toHaveBeenCalledExactlyOnceWith("high");

  saved('{"sound":"low"}');
  await expect.element(screen.getByRole("radio", { name: "小" })).toBeChecked();
  expect(preview).toHaveBeenCalledTimes(1);
});

test("保存できなくても表示を切り替え、保存できなかったことを伝える", async () => {
  const screen = await render(SettingsPage, { data, params: {}, form: null });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("容量不足");
  });
  const off = screen.getByRole("radio", { name: "オフ" });
  await off.click();
  await expect.element(off).toBeChecked();
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent(
      "この画面では反映されていますが、次に開いたときには元に戻ることがあります。",
    );
});
