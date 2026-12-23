import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import MergeForm from "./MergeForm.svelte";

const { goto } = vi.hoisted(() => ({
  goto: vi.fn<(url: string, options: object) => Promise<void>>(),
}));
vi.mock("$app/navigation", () => ({ goto }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test.each([
  ["引き継ぐ", "POST"],
  ["引き継がない", "DELETE"],
])("「%s」のあとは渡された戻り先へ移る", async (label, method) => {
  const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", send);
  const screen = await render(MergeForm, { returnTo: "/rooms/jyxedzgcnr" });
  await screen.getByRole("button", { name: label, exact: true }).click();
  expect(send).toHaveBeenCalledWith("/api/account/merge", { method });
  await vi.waitFor(() =>
    expect(goto).toHaveBeenCalledWith("/rooms/jyxedzgcnr", { invalidateAll: true }),
  );
});

test("戻り先がなければロビーへ移る", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () => new Response(null, { status: 204 })),
  );
  const screen = await render(MergeForm);
  await screen.getByRole("button", { name: "引き継ぐ", exact: true }).click();
  await vi.waitFor(() => expect(goto).toHaveBeenCalledWith("/", { invalidateAll: true }));
});
