<script lang="ts">
  import ShareSheet from "@tetraboard/ui/ShareSheet";
  import { tournamentShareText } from "./share.ts";

  let { title, rank }: { title: string; rank: number | null } = $props();
  let open = $state(false);
</script>

<button class="share" type="button" aria-haspopup="dialog" onclick={() => (open = true)}>
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6 11v9h12v-9M12 16V3m0 0-4 4m4-4 4 4" />
  </svg>
  共有
</button>

{#if open}
  <ShareSheet
    label="結果を共有"
    close={() => (open = false)}
    lead={rank === null
      ? "大会の URL を送ります。"
      : "順位と大会の URL を送ります。ほかの人の名前は入りません。"}
    text={tournamentShareText(title, rank)}
    url={location.origin + location.pathname}
    xLabel="結果を X で共有"
    xPrimary
  />
{/if}

<style>
  .share {
    display: inline-flex;
    flex: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-width: var(--control);
    min-height: var(--control);
    padding: var(--s1) var(--s2);
    border: var(--bw) solid var(--c-lobby-panel-border);
    border-radius: var(--r-panel);
    background: var(--c-lobby-panel);
    color: inherit;
    font: inherit;
    font-size: var(--fs-compact);
    cursor: pointer;
  }
  svg {
    width: var(--fs-lobby-title);
    height: var(--fs-lobby-title);
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
