import { env } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { load, trailingSlash } from "../../../routes/(app)/players/[id]/+page.server";
import { findPublicPlayer, resolvePublicPlayer } from "./public-player.ts";

const publicId = (tail: string) => `abcdef00-0000-4000-8000-00000000000${tail}`;

test("旧版の公開 ID から今のプレイヤーページへ直接転送する", async () => {
  const member = "00000000-0000-4000-8000-000000000091";
  const unclaimed = "00000000-0000-4000-8000-000000000092";
  const guest = "00000000-0000-4000-8000-000000000093";
  const source = "00000000-0000-4000-8000-000000000094";
  const deleted = "00000000-0000-4000-8000-000000000095";
  const recordOnly = "00000000-0000-4000-8000-000000000096";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(recordOnly),
    env.DB.prepare("INSERT INTO legacy_record_accounts VALUES (?, ?)").bind(recordOnly, "旧版の人"),
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0), (?, 0)").bind(
      member,
      unclaimed,
      guest,
    ),
    env.DB.prepare(
      "INSERT INTO account_identities VALUES ('google', 'member', ?, 0), ('google', 'unclaimed', ?, 0)",
    ).bind(member, unclaimed),
    env.DB.prepare(
      "INSERT INTO profiles (account_id, display_name, handle, updated_at) VALUES (?, '四つ葉', 'clover_4', 0)",
    ).bind(member),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, member),
    env.DB.prepare("INSERT INTO deleted_accounts VALUES (?, 0)").bind(deleted),
    ...[member, unclaimed, guest, source, deleted, "unknown-account", recordOnly].map(
      (accountId, index) =>
        env.DB.prepare("INSERT INTO legacy_profile_ids VALUES (?, ?)").bind(
          publicId(String(index)),
          accountId,
        ),
    ),
  ]);

  const setHeaders = vi.fn<(headers: Record<string, string>) => void>();
  function read(id: string) {
    setHeaders.mockClear();
    return load({
      params: { id },
      url: new URL(`https://tetraboard.net/players/${id}/?from=old%20site`),
      setHeaders,
    } as unknown as Parameters<typeof load>[0]);
  }
  expect(trailingSlash).toBe("ignore");
  for (const [id, status, segment] of [
    [publicId("0").toUpperCase(), 302, "@clover_4"],
    [publicId("1"), 301, unclaimed],
    [publicId("2"), 301, guest],
    [publicId("3"), 302, "@clover_4"],
  ] as const) {
    const path = `/users/${segment}`;
    await expect(read(id)).rejects.toMatchObject({ status, location: `${path}?from=old%20site` });
    expect(setHeaders).toHaveBeenCalledWith({ "X-Robots-Tag": "noindex" });
    await expect(resolvePublicPlayer(env.DB, segment, path)).resolves.toMatchObject({
      kind: "player",
    });
  }
  await expect(read(publicId("4"))).rejects.toMatchObject({
    status: 404,
    body: { message: "このプレイヤーは退会しました。" },
  });
  expect(setHeaders).toHaveBeenCalledWith({ "X-Robots-Tag": "noindex" });
  await expect(findPublicPlayer(env.DB, recordOnly)).resolves.toEqual({ kind: "unknown" });
  for (const id of [publicId("5"), publicId("6"), "not-a-uuid"]) {
    await expect(read(id)).rejects.toMatchObject({ status: 404 });
    expect(setHeaders).toHaveBeenCalledWith({ "X-Robots-Tag": "noindex" });
  }
});
