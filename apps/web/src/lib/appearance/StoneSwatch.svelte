<script lang="ts">
  // 石の組の見本。盤の部品は押せるマスを持つので、見本は石と線だけを描く。
  import Stone from "@tetraboard/stone-ui/Stone";
  import StoneDefs from "@tetraboard/stone-ui/StoneDefs";
  import { setStoneShade } from "@tetraboard/stone-ui/shade";
  import { stoneLookStyle, stoneLook, type StoneFamily } from "@tetraboard/stone-ui/look";

  let { family, id }: { family: StoneFamily; id: string } = $props();
  const shade = $props.id();
  setStoneShade(shade);
  const look = $derived(stoneLook(family, id));
  const cell = $derived(family === "reversi");
  const size = $derived(cell ? 0.88 : 0.92);
  const offset = $derived((1 - size) / 2);
</script>

<div class="swatch" class:cell class:grid={!cell} style={stoneLookStyle(look)}>
  <svg viewBox="-0.12 -0.12 3.24 2.24" aria-hidden="true">
    <StoneDefs id={shade} />
    {#if cell}
      <path d="M1 0v2M2 0v2M0 1h3" class="line" />
    {:else}
      <path d="M0.5 0v2M1.5 0v2M2.5 0v2M0 0.5h3M0 1.5h3" class="line" />
    {/if}
    <Stone color="black" x={offset} y={offset} {size} />
    <Stone color="white" x={1 + offset} y={offset} {size} />
    <Stone color="red" x={1 + offset} y={1 + offset} {size} />
    <Stone color="blue" x={2 + offset} y={1 + offset} {size} />
    {#if cell}
      <circle cx="1.5" cy="0.5" r="0.1" class="last" />
      <circle cx="0.5" cy="1.5" r="0.12" class="dot" />
    {:else}
      {#if look.vars["--stone-last-move-gap"]}
        <circle cx="1.5" cy="0.5" r="0.435" class="last-gap" />
      {/if}
      <circle cx="1.5" cy="0.5" r="0.49" class="last-ring" />
    {/if}
  </svg>
</div>

<style>
  .swatch {
    overflow: hidden;
    border-radius: var(--r-chip);
  }
  .cell {
    background: var(--c-felt, #2e8a57);
    background-image: var(--stone-board-texture, none);
  }
  .grid {
    background: var(--c-grid-board, #e7c48c);
    background-image: var(--stone-board-texture, none);
  }
  svg {
    display: block;
    width: 100%;
  }
  .cell .line {
    fill: none;
    stroke: var(--c-felt-line, #1a5737);
    stroke-width: var(--stone-line-width, 0.025);
  }
  .grid .line {
    fill: none;
    stroke: var(--c-grid-board-line, #72502e);
    stroke-width: var(--stone-line-width, 0.04);
  }
  .last {
    fill: var(--c-reversi-last);
    stroke: rgb(0 0 0 / 35%);
    stroke-width: 0.02;
  }
  .dot {
    fill: var(--stone-dot, rgb(255 255 255 / 70%));
  }
  .last-gap {
    fill: none;
    stroke: var(--stone-last-move-gap);
    stroke-width: 0.05;
  }
  .last-ring {
    fill: none;
    stroke: var(--stone-last-move, var(--c-gomoku-last));
    stroke-width: 0.08;
  }
</style>
