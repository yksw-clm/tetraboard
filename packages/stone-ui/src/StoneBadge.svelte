<script lang="ts">
  // oxlint-disable-next-line import/no-unassigned-import -- 石の表示で使う色。
  import "./stone.css";
  import { stoneBadgeStyle, useStoneLook } from "./look-context";
  import { colorNames, type StoneColor } from "./types";

  const look = useStoneLook();

  let { color, count }: { color: StoneColor; count?: number } = $props();
</script>

<span
  class="stone-badge"
  class:light={color === "white"}
  role="img"
  aria-label={count === undefined ? colorNames[color] : `${colorNames[color]} ${count} 石`}
  style={stoneBadgeStyle(look())}
  style:background={`var(--c-stone-${color})`}
>
  {#if count !== undefined}<span>{count}</span>{/if}
</span>

<style>
  .stone-badge {
    display: grid;
    place-items: center;
    border-radius: 50%;
    color: #fff;
    /* SeatBadge が枠の大きさに合わせて --seat-badge-font を渡す。 */
    font-size: var(--seat-badge-font);
    font-weight: 700;
    line-height: 1;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
    box-shadow: 0 0 0 1px var(--c-surface);
  }
  .light {
    color: var(--c-text);
    box-shadow: inset 0 0 0 1px var(--c-stone-white-edge);
  }
</style>
