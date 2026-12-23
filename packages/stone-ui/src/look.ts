export type StoneLook = { id: string; vars: Readonly<Record<string, string>> };
export const standardStoneLook: StoneLook = { id: "standard", vars: {} };

/** 組の CSS 変数を style の文字にする。 */
export function stoneLookStyle(look: StoneLook): string {
  return Object.entries(look.vars)
    .map(([name, value]) => `${name}:${value};`)
    .join("");
}

export type StoneFamily = "reversi" | "gomoku";
const colors = ["black", "white", "red", "blue"] as const;

/** 光沢をなくした平らな石にする（明るい所と暗い所を地の色にそろえる）。 */
function flat(base: Record<(typeof colors)[number], string>): StoneLook["vars"] {
  return Object.fromEntries(
    colors.flatMap((color) => [
      [`--c-stone-${color}-hi`, base[color]],
      [`--c-stone-${color}-lo`, base[color]],
    ]),
  );
}

const standardBase = { black: "#222624", white: "#fbfbf7", red: "#e25248", blue: "#2f6fd6" };

export const stoneLooks: Record<StoneFamily, Readonly<Record<string, StoneLook["vars"]>>> = {
  reversi: {
    clear: {
      ...flat(standardBase),
      "--c-felt": "#2a7d4f",
      "--c-felt-line": "#0c3720",
      "--stone-line-width": "0.045",
      "--stone-rim-width": "0.07",
      "--c-stone-black-edge": "#000000",
      "--c-stone-white-edge": "#4d524c",
      "--c-stone-red-edge": "#7a1d16",
      "--c-stone-blue-edge": "#0f336e",
      "--stone-edge-width": "0.065",
      "--stone-shadow": "transparent",
    },
    walnut: {
      "--c-felt": "#7f5437",
      "--c-felt-line": "#3b2414",
      "--stone-board-texture":
        "repeating-linear-gradient(92deg, rgb(0 0 0 / 0%) 0 5px, rgb(0 0 0 / 9%) 5px 7px, rgb(255 225 190 / 7%) 7px 9px, rgb(0 0 0 / 0%) 9px 17px, rgb(0 0 0 / 6%) 17px 18px), linear-gradient(175deg, #8c5d3d, #74492f)",
      "--stone-board-shadow": "0 3px 12px rgb(40 20 8 / 30%)",
      "--c-stone-black-hi": "#676c68",
      "--c-stone-black-edge": "#0a0b0a",
      "--c-stone-white": "#fbf5e6",
      "--c-stone-white-hi": "#ffffff",
      "--c-stone-white-lo": "#e2d5b8",
      "--c-stone-white-edge": "#8a7656",
      "--c-stone-red-hi": "#f7a094",
      "--c-stone-blue-hi": "#8ab4f0",
      "--stone-edge-width": "0.035",
      "--stone-shadow": "rgb(30 14 4 / 38%)",
    },
    slate: {
      ...flat(standardBase),
      "--c-felt": "#2d4357",
      "--c-felt-line": "#7d95aa",
      "--stone-board-texture": "linear-gradient(145deg, #384f65, #23374a)",
      "--stone-board-shadow": "0 3px 12px rgb(10 20 30 / 35%)",
      "--c-stone-black": "#161b21",
      "--c-stone-black-hi": "#161b21",
      "--c-stone-black-lo": "#161b21",
      "--c-stone-black-edge": "#a9bccc",
      "--c-stone-white-edge": "#dfe8ef",
      "--c-stone-red-edge": "#ffc2bb",
      "--c-stone-blue-edge": "#b4cff5",
      "--stone-edge-width": "0.05",
      "--stone-shadow": "rgb(0 0 0 / 30%)",
    },
  },
  gomoku: {
    clear: {
      ...flat(standardBase),
      "--c-grid-board": "#ecca94",
      "--c-grid-board-line": "#2e1d0b",
      "--stone-line-width": "0.055",
      "--c-stone-black-edge": "#000000",
      "--c-stone-white-edge": "#4d524c",
      "--c-stone-red-edge": "#7a1d16",
      "--c-stone-blue-edge": "#0f336e",
      "--stone-edge-width": "0.065",
      "--stone-shadow": "transparent",
    },
    celadon: {
      "--c-grid-board": "#b9d5c4",
      "--c-grid-board-line": "#3a5748",
      "--stone-board-texture":
        "radial-gradient(120% 90% at 30% 15%, rgb(255 255 255 / 30%), rgb(255 255 255 / 0%) 60%), linear-gradient(160deg, #c1dccb, #aecbb9)",
      "--stone-board-shadow": "0 3px 12px rgb(20 50 35 / 20%)",
      // 磁器のような、つやを抑えた石。
      "--c-stone-black": "#262b2c",
      "--c-stone-black-hi": "#3a4142",
      "--c-stone-black-lo": "#1d2122",
      "--c-stone-black-edge": "#121515",
      "--c-stone-white": "#fbf9f1",
      "--c-stone-white-hi": "#ffffff",
      "--c-stone-white-lo": "#e9e6da",
      "--c-stone-white-edge": "#5b6e63",
      "--c-stone-red-hi": "#ea7469",
      "--c-stone-red-lo": "#cc4339",
      "--c-stone-blue-hi": "#5288df",
      "--c-stone-blue-lo": "#2862c2",
      "--stone-edge-width": "0.035",
      "--stone-shadow": "rgb(25 55 40 / 22%)",
    },
    // 夜藍の盤。最後の手の輪だけ、盤の上で見える明るい紫にする（決まりの例外）。
    indigo: {
      "--c-grid-board": "#1e334c",
      "--c-grid-board-line": "#8aa3b6",
      "--stone-board-texture": "radial-gradient(110% 90% at 50% 35%, #29446a, #172840)",
      "--stone-board-shadow": "0 3px 12px rgb(5 10 25 / 40%)",
      "--c-stone-black": "#121821",
      "--c-stone-black-hi": "#4a5869",
      "--c-stone-black-lo": "#080b10",
      "--c-stone-black-edge": "#b8c9d4",
      "--c-stone-white-edge": "#ffffff",
      "--c-stone-red-edge": "#ffc1b9",
      "--c-stone-blue-edge": "#bcdcff",
      "--stone-edge-width": "0.05",
      "--stone-shadow": "rgb(0 0 0 / 35%)",
      "--last-move-mark": "#c4b5fd",
      "--stone-last-move-gap": "var(--c-grid-board)",
      "--stone-forbidden": "#ff8a80",
      "--stone-dot": "rgb(255 255 255 / 80%)",
    },
  },
};

export function stoneLook(family: StoneFamily, id: string | undefined): StoneLook {
  if (!Object.hasOwn(stoneLooks, family) || id === undefined) return standardStoneLook;
  const familyLooks = stoneLooks[family];
  return Object.hasOwn(familyLooks, id) ? { id, vars: familyLooks[id]! } : standardStoneLook;
}
