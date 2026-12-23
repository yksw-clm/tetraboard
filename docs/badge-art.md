# バッジの絵の作り方

バッジの絵（[ADR 0189](adr/0189-badge-art.md)）は `apps/web/static/badges/v1/<ゲーム>/<種類>-star-<段>.webp` にある透過 256px の WebP である。四人将棋（対局数・優勝数・撃破数・完全優勝）と四人リバーシ（対局数・優勝数）の 18 枚は旧版の絵をそのまま使っている。残りの 30 枚は、いちばん近い旧版の絵を見本（reference image）にして、Codex の imagegen スキルの組み込み `image_gen` で作った（2026-12-23）。旧版ではプロンプトが残っておらず困ったので、絵を足すときはこの文書に書き足す。

## 足すときの手順

1. いちばん近い旧版の絵を見本に選ぶ。同じ段（★の数）で、同じ形の絵（盤なら対局数、杯なら優勝数）にする。WebP は `dwebp` で PNG に戻す。
2. 同じ種類のほかの段がもうあれば、それも 2 枚目の見本に付ける（中央の絵と地の色をそろえるため）。
3. 下の「頼み方」「共通の指示」と、絵ごとの指示で 1 枚ずつ頼む。見本は `codex exec -i <画像>` で付ける（会話に載り、`view_image` と同じ扱いになる）。CLI（`OPENAI_API_KEY`）には切り替えない。
4. できた絵を拡大して確かめる: ★の数、字が入っていないか（駒は無地）、石や駒の数と色、縁・プレート・宝石の色、背景が本当に透過か（四隅と外周に白や市松が残っていないか）、メダルの外形が正方形の 2〜98% に収まるか。
5. だめな所は、できた絵を編集の対象として付け、直す 1 か所だけを頼む（下の「直した点」に例がある）。
6. 256px に縮めて `cwebp -q 85 -alpha_q 90 -m 6` で WebP にし、`static/badges/v1/` に置く。中身を変えるときは `v2` の新しいパスにする（`_headers` で 1 年キャッシュしている）。
7. ★3 の絵には空いたプレートを残す。累計の数は画面の側で重ねる。プレートの位置が既定（中心 x 50%・y 70%、幅 52%）とずれるときは `apps/web/src/lib/badges/art.ts` に足す。

## 頼み方（毎回同じ）

```text
Use the imagegen skill in its default built-in mode: call the built-in image_gen tool. Never use the CLI fallback or OPENAI_API_KEY.
The attached image(s) are reference images (role: reference image; the first one is the template).
Generate exactly one image with this prompt:

<共通の指示>

<絵ごとの指示>

After generating, copy the generated PNG file (from $CODEX_HOME/generated_images/...) to ./gen/<name>.png in the current directory. Do not create or edit any other file. Finally print the source path you copied from.
```

直すとき（編集）は、共通の指示を付けず、直しの指示だけを書く。

## 共通の指示

```text
Use the attached reference badge image as the exact template and recreate the same badge.
Keep IDENTICAL to the reference: the circular medal shape, rim thickness and bevel, the metal and its color (bronze, silver or gold as in the reference), the laurel branches (number of leaves, position, shape), the number and position of the small stars at the bottom, any ribbon, plate, banner or gem ornaments, the light direction (highlight from the upper left), the medal size and the empty margin inside the square canvas, and the painted semi-realistic game-icon rendering style with the same level of detail.
Change ONLY two things: the central emblem and the enamel background color, as described below.
No text, letters, numbers, kanji or characters anywhere in the image (game pieces stay blank).
Background: genuinely transparent (real alpha channel). No white, gray or checkerboard pattern around the medal.
Square 1:1 canvas, medal centered with the same padding as the reference.
```

## 絵ごとの指示

見本の名前は旧版の絵（`static/badges/v1/` の同じ名前の旧版の 18 枚）か、先に作った絵である。

### 大会参加（四人将棋）

- ★1: 見本 `four-shogi/games-star-1`。

```text
Central emblem (tournament participation): ONE large tournament flag on a single golden pole, standing upright and slightly waving, filling the same area as the board emblem in the reference. The flag cloth is cream white and shows one embossed blank shogi piece mark (a pentagon with a pointed top, no characters, wood color) in its center. Only one flag, no second flag, no crossed poles. It must read clearly as a flag even when the badge is shown at 56 pixels.
Enamel background color: keep exactly the same orange enamel as the reference.
```

- ★2・★3: 見本 `four-shogi/games-star-2`（★3 は `games-star-3`）と、できた大会参加 ★1。

```text
Central emblem (tournament participation): ONE large tournament flag on a single golden pole, standing upright and slightly waving, filling the same area as the board emblem in the reference. The flag cloth is cream white and shows one embossed blank shogi piece mark (a pentagon with a pointed top, no characters, wood color) in its center. Only one flag, no second flag, no crossed poles. It must read clearly as a flag even when the badge is shown at 56 pixels.
Enamel background color: keep exactly the same orange enamel as the reference.
The SECOND attached image is the same badge at another tier that was already made: copy its central emblem (the single flag and its mark) exactly, same shapes, colors, size and position. Use the FIRST attached image (the template) for everything else, INCLUDING its enamel background color: metal and its color, rim, laurel, number of stars, plate, gems and ornaments.
Keep the plate of the template empty, exactly as in the template.
```

- 直した点: ★3 の地が旧版の★3 より赤く濃かった。編集の対象に ★3、色の見本に `four-shogi/games-star-3` を付けて直した。

```text
Edit the FIRST attached image (role: edit target). Change only one thing and keep every other pixel the same: the orange enamel background is too red and dark. Recolor the enamel background (and the enamel visible around the flag and laurel) to exactly the same bright golden yellow-orange enamel as the SECOND attached image (role: color reference only), with the same gloss and vignette. Do not change the flag, the gold rim, the laurel, the empty dark plate or the stars. Keep the background genuinely transparent (real alpha), no halo.
```

### 大会参加（四人リバーシ）

- ★1: 見本 `four-reversi/games-star-1`。

```text
Central emblem (tournament participation): ONE large tournament flag on a single golden pole, standing upright and slightly waving, filling the same area as the board emblem in the reference. The flag cloth is cream white and shows a mark of four small round reversi discs in a 2 by 2 square: black, white, red and blue. Only one flag, no second flag, no crossed poles. It must read clearly as a flag even when the badge is shown at 56 pixels.
Enamel background color: keep exactly the same green enamel as the reference.
```

- ★2・★3: 見本 `four-reversi/games-star-2`（★3 は `games-star-3`）と、できた大会参加 ★1。

```text
Central emblem (tournament participation): ONE large tournament flag on a single golden pole, standing upright and slightly waving, filling the same area as the board emblem in the reference. The flag cloth is cream white and shows a mark of four small round reversi discs in a 2 by 2 square: black, white, red and blue. Only one flag, no second flag, no crossed poles. It must read clearly as a flag even when the badge is shown at 56 pixels.
Enamel background color: keep exactly the same green enamel as the reference.
The SECOND attached image is the same badge at another tier that was already made: copy its central emblem (the single flag and its mark) exactly, same shapes, colors, size and position. Use the FIRST attached image (the template) for everything else, INCLUDING its enamel background color: metal and its color, rim, laurel, number of stars, plate, gems and ornaments.
Keep the plate of the template empty, exactly as in the template.
```

### 将棋 対局数

- ★1: 見本 `four-shogi/games-star-1`。

```text
Central emblem: a square shogi board in light wood with thin dark grid lines, seen from the front, with exactly two blank wooden shogi pieces (pentagon shape, pointed top, no characters) facing each other: one in the upper part pointing down, one in the lower part pointing up. Same size and position as the board emblem in the reference.
Enamel background color: deep indigo blue (like #2f55b0), with the same enamel texture, vignette and gloss as the reference.
```

- 直した点（★1）: 上の駒が両端の尖った形になった。できた絵を編集の対象にして直した。

```text
Edit the FIRST attached image (role: edit target). Change only one thing and keep every other pixel the same: the upper wooden piece on the board has the wrong shape (it is pointed at both ends). Make it the same blank shogi piece shape as the lower piece, rotated 180 degrees: a pentagon with a flat wide edge at the top, two sides narrowing downward, and a single point at the bottom. Same size, wood color and shading as the lower piece. No characters on the pieces.
Keep the background genuinely transparent (real alpha), no halo or colored fringe around the rim.
The SECOND attached image is the original style reference only.
```

- ★2・★3: 見本 `four-shogi/games-star-2`（★3 は `games-star-3`）と、できた将棋 対局数 ★1。

```text
Central emblem: a square shogi board in light wood with thin dark grid lines (3 by 3 cells visible), seen from the front, with exactly two blank wooden shogi pieces facing each other: the upper one is a pentagon with a flat top edge and a single point at the bottom (pointing down); the lower one is the same pentagon rotated, flat bottom edge and a single point at the top (pointing up). No characters on the pieces.
Enamel background color: deep indigo blue, the same as the second attached image.
The SECOND attached image is the same badge at another tier that was already made: copy its central emblem exactly (same shapes, colors, size and position) and use its enamel background color. Use the FIRST attached image (the template) for everything else: metal and its color, rim, laurel, number of stars, plate, gems and ornaments.
```

### 将棋 勝利数

- ★1〜★3: 見本 `four-shogi/wins-star-<段>` と、できた将棋 対局数 ★1（地の色）。

```text
Central emblem: the same trophy cup as the template, holding the same blank wooden shogi pieces as the template (no characters on any piece).
Enamel background color: deep indigo blue, exactly the same as the second attached image. If the template has small round gem ornaments, recolor them to blue.
The SECOND attached image is the same badge at another tier that was already made: copy its central emblem exactly (same shapes, colors, size and position) and use its enamel background color. Use the FIRST attached image (the template) for everything else: metal and its color, rim, laurel, number of stars, plate, gems and ornaments.
```

- 直した点（★2）: 杯が金になった。次の 1 文を足して作り直した。

```text
The trophy cup, its handles and the laurel must be SILVER exactly like the template (do not make the cup gold).
```

### リバーシ 勝利数

- ★3: 見本 `four-reversi/wins-star-3`。

```text
Central emblem: the same trophy cup as the reference, but the cup holds exactly four reversi discs: two black and two white (no red, no blue), arranged like the reference (two on top, two below).
Enamel background color: deep teal (like #118477), same enamel texture, vignette and gloss. Recolor the small round gem ornaments on the rim to teal as well. Keep the blank plate below the cup empty.
```

- ★1・★2: 見本 `four-reversi/wins-star-<段>` と、できたリバーシ 勝利数 ★3。

```text
Central emblem: the same trophy cup as the template, but the cup holds exactly four reversi discs: two black and two white (no red, no blue), arranged like the template (two on top, two below).
Enamel background color: deep teal, exactly the same as the second attached image. If the template has small round gem ornaments, recolor them to teal.
The SECOND attached image is the same badge at another tier that was already made: copy its central emblem exactly (same shapes, colors, size and position) and use its enamel background color. Use the FIRST attached image (the template) for everything else: metal and its color, rim, laurel, number of stars, plate, gems and ornaments.
```

### リバーシ 対局数

- ★1〜★3: 見本 `four-reversi/games-star-<段>` と、できたリバーシ 勝利数 ★3（地の色）。

```text
Central emblem: the same square reversi board as the template (2 by 2 green squares in a metal frame), but with exactly four discs: black at top left, white at top right, white at bottom left, black at bottom right (no red, no blue).
Enamel background color: deep teal, exactly the same as the second attached image.
The SECOND attached image is the same badge at another tier that was already made: copy its central emblem exactly (same shapes, colors, size and position) and use its enamel background color. Use the FIRST attached image (the template) for everything else: metal and its color, rim, laurel, number of stars, plate, gems and ornaments.
```

### 五目並べ 対局数

- ★2: 見本 `four-reversi/games-star-2`。

```text
Central emblem: a square gomoku board in light wood with a grid of thin dark lines (about 5 by 5 lines visible), seen from the front, with round go stones placed ON the line intersections: three black stones in a short diagonal row and two white stones next to them. Same frame, size and position as the board emblem in the reference.
Enamel background color: deep violet (like #6646bd), same enamel texture, vignette and gloss.
```

- 直した点（★2）: 黒石の間に線が引かれていた。

```text
Edit the FIRST attached image (role: edit target). Change only one thing and keep every other pixel the same: remove the thin dark line that connects the three black stones on the board, so the stones stand separately on the grid intersections. Restore the board grid lines and wood under where the connecting line was. Keep the background genuinely transparent (real alpha), no halo.
```

- ★1・★3: 見本 `four-reversi/games-star-<段>` と、できた五目並べ 対局数 ★2。

```text
Central emblem: a square gomoku board in light wood with a grid of thin dark lines (about 7 by 7 lines visible) inside the same metal frame as the template, seen from the front, with round go stones placed ON the line intersections: three black stones in a short diagonal row and two white stones next to them. The stones are separate; there is NO line, stick or connector drawn between the stones.
Enamel background color: deep violet, exactly the same as the second attached image.
The SECOND attached image is the same badge at another tier that was already made: copy its central emblem exactly (same shapes, colors, size and position) and use its enamel background color. Use the FIRST attached image (the template) for everything else: metal and its color, rim, laurel, number of stars, plate, gems and ornaments.
```

- 直した点（★3）: プレートと宝石が見本のまま緑だった。

```text
Edit the FIRST attached image (role: edit target). Change only the color of two parts and keep every other pixel the same: the empty plate below the board is green and the small round gems on the rim are green. Recolor the plate to the same deep violet as the enamel background (keep its gold frame, keep it empty), and recolor all the small round gems to violet. Keep the background genuinely transparent (real alpha), no halo.
```

### 五目並べ 勝利数

- ★1〜★3: 見本 `four-reversi/wins-star-<段>` と、できた五目並べ 対局数 ★2（地の色）。

```text
Central emblem: the same trophy cup as the template, but the cup holds exactly four round go stones (rounded lens shape, glossy): two black and two white (no red, no blue), arranged like the template (two on top, two below).
Enamel background color: deep violet, exactly the same as the second attached image. If the template has small round gem ornaments, recolor them to violet.
The SECOND attached image is the same badge at another tier that was already made: copy its central emblem exactly (same shapes, colors, size and position) and use its enamel background color. Use the FIRST attached image (the template) for everything else: metal and its color, rim, laurel, number of stars, plate, gems and ornaments.
```

### 四人五目並べ 優勝数

- ★3: 見本 `four-reversi/wins-star-3`。

```text
Central emblem: the same trophy cup as the reference, but the cup holds exactly four round go stones (rounded lens shape, slightly smaller and glossier than reversi discs): one black, one white, one red and one blue, arranged like the reference (two on top, two below).
Enamel background color: deep rose pink (like #c63c74), same enamel texture, vignette and gloss. Recolor the small round gem ornaments on the rim to rose as well. Keep the blank plate below the cup empty.
```

- ★1・★2: 見本 `four-reversi/wins-star-<段>` と、できた四人五目並べ 優勝数 ★3。

```text
Central emblem: the same trophy cup as the template, but the cup holds exactly four round go stones (rounded lens shape, glossy): one black, one white, one red and one blue, arranged like the template (two on top, two below).
Enamel background color: deep rose pink, exactly the same as the second attached image. If the template has small round gem ornaments, recolor them to rose.
The SECOND attached image is the same badge at another tier that was already made: copy its central emblem exactly (same shapes, colors, size and position) and use its enamel background color. Use the FIRST attached image (the template) for everything else: metal and its color, rim, laurel, number of stars, plate, gems and ornaments.
```

### 四人五目並べ 対局数

- ★1〜★3: 見本 `four-reversi/games-star-<段>` と、できた四人五目並べ 優勝数 ★3（地の色）。

```text
Central emblem: a square gomoku board in light wood with a grid of thin dark lines (about 7 by 7 lines visible) inside the same metal frame as the template, seen from the front, with exactly four round go stones placed ON line intersections, spread apart: one black, one white, one red and one blue. The stones are separate; there is NO line or connector between them.
Enamel background color: deep rose pink, exactly the same as the second attached image.
The SECOND attached image is the same badge at another tier that was already made: copy its central emblem exactly (same shapes, colors, size and position) and use its enamel background color. Use the FIRST attached image (the template) for everything else: metal and its color, rim, laurel, number of stars, plate, gems and ornaments.
```

- 直した点（★3）: 宝石が見本のまま緑だった。

```text
Edit the FIRST attached image (role: edit target). Change only one thing and keep every other pixel the same: the small round gems on the rim (top and sides) are green. Recolor all of them to rose pink to match the enamel background. Keep the background genuinely transparent (real alpha), no halo.
```
