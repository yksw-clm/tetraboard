<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import {
    DECLARATION_MIN_PIECES,
    DECLARATION_WIN_POINTS,
    IMPASSE_MIN_POINTS,
    MOVE_LIMIT,
  } from "@tetraboard/shogi/adjudication";

  let {
    ready,
    count,
    points,
    close,
    confirm,
  }: {
    ready: boolean;
    count: number;
    points: number;
    close: () => void;
    confirm: () => void;
  } = $props();
</script>

<Dialog dismissOnBackdrop={false} label="入玉を宣言しますか？" {close}>
  <h2>入玉を宣言しますか？</h2>
  <p>
    条件は、{MOVE_LIMIT} 手未満で自分の玉が敵陣にいて王手されておらず、敵陣に玉以外の自分の駒が
    {DECLARATION_MIN_PIECES} 枚以上あることです。
  </p>
  <p>
    敵陣の駒と持ち駒で {DECLARATION_WIN_POINTS} 点以上なら勝ち、{IMPASSE_MIN_POINTS}〜{DECLARATION_WIN_POINTS -
      1} 点なら引き分けです。条件を満たさない宣言は負けになります。
  </p>
  <p><strong>敵陣の駒 {count} 枚、点数 {points} 点</strong></p>
  <div class="confirmation">
    <Button onclick={close}>やめる</Button>
    <Button variant="primary" disabled={!ready} onclick={confirm}>宣言する</Button>
  </div>
</Dialog>

<style>
  h2 {
    margin: 0 0 var(--s4);
    font-size: var(--fs-heading);
  }
  p {
    margin: 0 0 var(--s3);
  }
  .confirmation {
    display: flex;
    gap: var(--s2);
    justify-content: flex-end;
  }
</style>
