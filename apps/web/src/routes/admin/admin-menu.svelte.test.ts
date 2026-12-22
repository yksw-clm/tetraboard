import { createRawSnippet } from "svelte";
import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import AdminLayout from "./+layout.svelte";

vi.mock("$app/state", () => ({
  page: { route: { id: "/admin" }, url: new URL("https://example.invalid/admin") },
}));

test("知らせの試験のリンクはステージングでだけ表示する", async () => {
  const data = { openCount: 0, newFeedbackCount: 0, testErrorEnabled: false };
  const children = createRawSnippet(() => ({ render: () => "<div></div>" }));
  const screen = await render(AdminLayout, { data, children, params: {} });
  const link = screen.getByRole("link", { name: "知らせの試験" });
  await expect.element(link).not.toBeInTheDocument();
  await screen.rerender({ data: { ...data, testErrorEnabled: true }, children, params: {} });
  await expect.element(link).toHaveAttribute("href", "/admin/test-error");
});
