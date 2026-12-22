<script lang="ts">
  import type { Snippet } from "svelte";
  import { premiumInfoPath } from "#lib/premium/paths.ts";

  let {
    preview,
    title,
    body,
    layout = "over",
  }: {
    preview: Snippet;
    title: string;
    body?: string;
    layout?: "over" | "below" | "side";
  } = $props();
</script>

<div class="upsell" class:below={layout === "below"} class:side={layout === "side"}>
  <div class="preview" aria-hidden="true" inert>
    {@render preview()}
  </div>
  <div class="message">
    <p class="title"><strong>{title}</strong></p>
    {#if body}<p>{body}</p>{/if}
    <div class="details">
      <a href={premiumInfoPath}>Premium について</a>
      <p class="sample-note">画面は見本です。</p>
    </div>
  </div>
</div>

<style>
  .upsell {
    position: relative;
    overflow: hidden;
    padding: var(--premium-preview-padding, var(--s4));
  }
  .preview {
    overflow: hidden;
    filter: blur(var(--premium-preview-blur));
    opacity: 0.8;
    mask-image: linear-gradient(black 85%, transparent);
    pointer-events: none;
    user-select: none;
  }
  .message {
    position: absolute;
    inset: var(--s8) var(--s4) auto;
    max-width: var(--premium-preview-card-width);
    margin-inline: auto;
    padding: var(--s4);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-lift);
    font-size: var(--fs-note);
  }
  p {
    margin: 0 0 var(--s2);
  }
  .sample-note {
    margin: var(--s2) 0 0;
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  a {
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
  .below .message {
    position: static;
    margin: var(--s2) var(--s3) var(--s3);
  }
  .side {
    display: grid;
    grid-template-columns: fit-content(50%) minmax(0, 1fr);
    align-items: center;
    gap: var(--s2);
    padding-inline: var(--s2);
  }
  .side .preview {
    grid-area: 1 / 2;
  }
  .side .message {
    grid-area: 1 / 1;
    position: static;
    margin: 0;
    padding: 0;
    background: transparent;
    border-radius: 0;
    box-shadow: none;
    font-size: var(--fs-small);
    line-height: 1.2;
  }
  .side p {
    margin: 0;
  }
</style>
