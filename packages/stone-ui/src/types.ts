export type StoneColor = "black" | "white" | "red" | "blue";
export type Square = { x: number; y: number };
export type BoardStone = Square & { color: StoneColor };

export const colorNames: Record<StoneColor, string> = {
  black: "黒",
  white: "白",
  red: "赤",
  blue: "青",
};
