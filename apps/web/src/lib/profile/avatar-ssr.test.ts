import Avatar from "@tetraboard/ui/Avatar";
import { render } from "svelte/server";
import { expect, test } from "vitest";

// サーバーで描いた HTML にインラインの聞き手があると、CSP（script-src-attr）に止められる。
test("サーバーで描いた画像にインラインの聞き手を付けない", () => {
  const { body } = render(Avatar, {
    props: { image: "/api/images/avatars/x", fallback: "/avatars/v1/black-stone.webp" },
  });
  expect(body).toContain("<img");
  expect(body).not.toMatch(/\son[a-z]+=/);
});
