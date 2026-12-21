import { describe, expect, it } from "vitest";
import { focus, positions } from "../../../scripts/game-art";
import { gameArtFocus, gameArtPositions } from "./game-art-positions";

describe("GameArt の局面", () => {
  it("書き出した局面は、いまの規則と CPU で作り直した局面と同じ", () => {
    // 規則や CPU が変わって食い違ったら `bun run --filter @tetraboard/web game-art` で作り直す。
    const placed = positions();
    expect(gameArtPositions).toEqual(placed);
    expect(gameArtFocus).toEqual(focus(placed));
  });
});
