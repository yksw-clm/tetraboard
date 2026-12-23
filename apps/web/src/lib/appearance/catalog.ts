export const appearanceFamilies = ["shogi"] as const;
export type AppearanceFamily = (typeof appearanceFamilies)[number];
export type AppearanceTier = "free" | "premium";
export type Appearance = Record<AppearanceFamily, string>;
export type AppearanceAccess = { appearance: Appearance; premium: boolean; canSave: boolean };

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
};

export function appearanceFamily(gameId: string): AppearanceFamily | undefined {
  return gameId === "shogi" || gameId === "four-shogi" ? "shogi" : undefined;
}

export function isAppearanceFamily(family: string): family is AppearanceFamily {
  return appearanceFamilies.some((known) => known === family);
}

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
