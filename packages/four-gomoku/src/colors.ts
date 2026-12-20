export const colors = ["black", "white", "red", "blue"] as const;
export const teamForColor = { black: 0, white: 1, red: 0, blue: 1 } as const;
export type Color = (typeof colors)[number];
