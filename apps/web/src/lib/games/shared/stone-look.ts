import { stoneLook, stoneLookStyle, type StoneFamily } from "@tetraboard/stone-ui/look";
import { useCurrentAppearance } from "#lib/appearance/current.svelte.ts";
import { appearanceFamily } from "#lib/appearance/families.ts";
import { lastMoveMark, type StoneGameId } from "./last-move-mark";

/** ゲームの最後の手の印の色（ADR 0082）と、本人が選んだ組（ADR 0150）の変数。組が後なので組の値が勝つ。 */
export function useStoneLookStyle(gameId: StoneGameId): () => string {
  const current = useCurrentAppearance();
  const family = appearanceFamily(gameId) as StoneFamily;
  return () =>
    `--last-move-mark:${lastMoveMark[gameId]};` +
    stoneLookStyle(stoneLook(family, current?.().appearance[family]));
}
