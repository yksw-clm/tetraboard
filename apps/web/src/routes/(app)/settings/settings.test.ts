import { expect, test } from "vitest";
import { load } from "./+page.server";

test.each(["", "?from=old&tag=a%2Bb&tag=2"])("音の設定への 307 にクエリを引き継ぐ %s", (search) => {
  const url = new URL(`https://tetraboard.net/settings${search}`);
  expect(() => load({ url } as Parameters<typeof load>[0])).toThrow(
    expect.objectContaining({ status: 307, location: `/settings/sound${search}` }),
  );
});
