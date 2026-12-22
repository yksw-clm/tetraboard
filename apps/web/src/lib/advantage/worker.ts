/* oxlint-disable unicorn/require-post-message-target-origin -- 専用 Worker は呼び出し元のページだけに返す。 */
import { loadAdvantageGame } from "./games";
import type { AdvantageRequest, AdvantageResponse } from "./protocol";

function send(response: AdvantageResponse) {
  self.postMessage(response);
}

self.addEventListener("message", async ({ data }: MessageEvent<AdvantageRequest>) => {
  try {
    const { gameId, states, from, previousExact } = data;
    if (
      !Array.isArray(states) ||
      !Number.isInteger(from) ||
      from < 0 ||
      from > states.length ||
      typeof previousExact !== "boolean" ||
      (from === 0 && previousExact)
    ) {
      throw new Error("形勢の計算の範囲が正しくありません。");
    }
    const game = await loadAdvantageGame(gameId);
    if (!game) throw new Error("形勢を計算できないゲームです。");
    let index = from;
    for (const advantage of game.assess(states, from, previousExact)) {
      send({ index: index++, advantage });
    }
    send({ done: true });
  } catch {
    send({ error: true });
  }
});
