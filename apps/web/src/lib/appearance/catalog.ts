import { isAppearanceFamily, type AppearanceFamily } from "./families";

export * from "./families";
export type AppearanceTier = "free" | "premium";

export const appearanceFamilyInfo: Record<
  AppearanceFamily,
  { title: string; games: string; swatch: "shogi" | "cell" | "grid" }
> = {
  shogi: { title: "盤と駒の見た目", games: "将棋・四人将棋", swatch: "shogi" },
  reversi: { title: "盤と石の見た目", games: "リバーシ・四人リバーシ", swatch: "cell" },
  gomoku: { title: "盤と石の見た目", games: "五目並べ・四人五目並べ", swatch: "grid" },
};

export const appearanceCatalog: Record<
  AppearanceFamily,
  readonly { id: string; name: string; tier: AppearanceTier }[]
> = {
  shogi: [
    { id: "standard", name: "標準", tier: "free" },
    { id: "clear", name: "くっきり", tier: "free" },
    { id: "dark", name: "ダーク", tier: "premium" },
    { id: "futamoji", name: "二文字", tier: "premium" },
  ],
  reversi: [
    { id: "standard", name: "標準", tier: "free" },
    { id: "clear", name: "くっきり", tier: "free" },
    { id: "walnut", name: "ウォールナット", tier: "premium" },
    { id: "slate", name: "スレート", tier: "premium" },
  ],
  gomoku: [
    { id: "standard", name: "標準", tier: "free" },
    { id: "clear", name: "くっきり", tier: "free" },
    { id: "celadon", name: "青磁", tier: "premium" },
    { id: "indigo", name: "夜藍", tier: "premium" },
  ],
};

export function usableChoice(
  family: AppearanceFamily,
  choice: string | undefined,
  premium: boolean,
): string {
  const entry = isAppearanceFamily(family)
    ? appearanceCatalog[family].find(({ id }) => id === choice)
    : undefined;
  return entry && (entry.tier === "free" || premium) ? entry.id : "standard";
}
