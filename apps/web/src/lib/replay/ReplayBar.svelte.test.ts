import { expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import ReplayBar from "./ReplayBar.svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のボタンと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

test("再生の帯で進む、戻る、最初と最後へ移動する", async () => {
  const go = vi.fn<(step: number) => void>();
  const screen = await render(ReplayBar, { step: 3, last: 3, go });
  const back = screen.getByRole("button", { name: "1 手戻る" });
  const next = screen.getByRole("button", { name: "1 手進む" });
  const slider = screen.getByRole("slider", { name: "手数" });

  await expect.element(next).toBeDisabled();
  await back.click();
  expect(go).toHaveBeenLastCalledWith(2);
  await screen.rerender({ step: 2 });
  await next.click();
  expect(go).toHaveBeenLastCalledWith(3);
  await userEvent.keyboard("{ArrowLeft}");
  expect(go).toHaveBeenLastCalledWith(1);
  await userEvent.keyboard("{ArrowRight}");
  expect(go).toHaveBeenLastCalledWith(3);
  await userEvent.keyboard("{Home}");
  expect(go).toHaveBeenLastCalledWith(0);
  await screen.rerender({ step: 0 });
  await expect.element(back).toBeDisabled();
  await userEvent.keyboard("{End}");
  expect(go).toHaveBeenLastCalledWith(3);

  const input = slider.element() as HTMLInputElement;
  input.focus();
  go.mockClear();
  await userEvent.keyboard("{ArrowRight}");
  expect(go).toHaveBeenCalledExactlyOnceWith(1);
});
