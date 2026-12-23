<script lang="ts">
  import type { BoardTopic } from "./types";
  let { topic }: { topic: BoardTopic } = $props();
</script>

{#if topic.replies}
  <span>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11h-9l-5 4v-4H4z" /></svg>
    返信 {topic.replies}
  </span>
{:else if topic.kind === "tournament"}
  <span class="first">最初に書いてみる</span>
{:else}
  <span>返信はまだ</span>
{/if}

<style>
  span {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
    color: var(--c-muted);
    font-size: var(--fs-small);
    white-space: nowrap;
  }
  svg {
    width: var(--s4);
    height: var(--s4);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linejoin: round;
  }
  .first {
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
</style>
