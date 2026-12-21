/* oxlint-disable unicorn/require-post-message-target-origin -- 専用 Worker は呼び出し元のページだけに返す。 */
import { loadPracticeRules } from "./cpu-rules";
import type { CpuRequest } from "./cpu";

self.addEventListener(
  "message",
  async ({ data }: MessageEvent<CpuRequest | { gameId: string }>) => {
    try {
      const game = await loadPracticeRules(data.gameId);
      if (!game?.cpu) throw new Error("CPU の規則がありません。");
      if (!("id" in data)) {
        self.postMessage({ ready: true });
        return;
      }
      const { id, view, seat, level } = data;
      self.postMessage({ id, action: game.cpu.choose(view, seat, level, Math.random) });
    } catch {
      self.postMessage({ error: true });
    }
  },
);
