import { autoAvatar } from "#lib/profile/avatars.ts";
import { defaultName } from "#lib/profile/rules.ts";

// 画面の部品のテストでは D1 がないので、ルームの画面が名前を引く API（ADR 0062）に、
// 未設定のゲストの名前とアイコンを返す。fetch を差し替えるテストは、この上から差し替える。
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (input, init) => {
  const url = new URL(
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    location.href,
  );
  if (url.pathname === "/api/players") {
    const ids = url.searchParams.get("ids")?.split(",").filter(Boolean) ?? [];
    return Promise.resolve(
      Response.json(
        Object.fromEntries(
          ids.map((id) => [
            id,
            { name: defaultName(id, false), avatar: autoAvatar(id), handle: null, deleted: false },
          ]),
        ),
      ),
    );
  }
  return realFetch(input, init);
};
