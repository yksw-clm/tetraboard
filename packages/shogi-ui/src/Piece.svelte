<script lang="ts">
  import { pieces } from "./assets";
  let {
    kind,
    promoted = false,
    angle = 0,
    x = 0,
    y = 0,
    size = 1,
  }: {
    kind: string;
    promoted?: boolean;
    angle?: number;
    x?: number;
    y?: number;
    size?: number;
  } = $props();
  const columns: Record<string, number> = {
    king: 0,
    rook: 1,
    bishop: 2,
    gold: 3,
    silver: 4,
    knight: 5,
    lance: 6,
    pawn: 7,
  };
</script>

<!--
  回転は外側の g に付ける。入れ子の svg の transform 属性は SVG 2 からの機能で、
  Safari（WebKit）は無視して駒を回さない。
-->
<g transform={`rotate(${angle} ${x + size / 2} ${y + size / 2})`}>
  <svg
    {x}
    {y}
    width={size}
    height={size}
    viewBox={`${(columns[kind] ?? 0) * 70} ${promoted ? 74 : 0} 70 74`}
    aria-hidden="true"
  >
    <image href={pieces} width="560" height="296" />
  </svg>
</g>
