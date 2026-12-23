<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import { requestTutorial } from "./request";

  let {
    tutorial,
    href,
  }: {
    tutorial?: (event: MouseEvent) => void;
    href?: string;
  } = $props();
</script>

<div class="card">
  <div>
    <strong>動かして覚える</strong>
    <p>練習の盤で、3 つの手順を指しながら覚えます（1 分ほど）。</p>
  </div>
  {#if href}
    <Button {href} variant="primary" size="compact" onclick={requestTutorial}>始める</Button>
  {:else}
    <Button variant="primary" size="compact" onclick={tutorial}>始める</Button>
  {/if}
</div>

<style>
  .card {
    display: flex;
    align-items: center;
    gap: var(--s3);
    justify-content: space-between;
    background: var(--c-accent-soft);
    border-radius: var(--r-panel);
    padding: var(--s3);
    color: var(--c-accent-text);
  }
  p {
    margin: var(--s1) 0 0;
    font-size: var(--fs-note);
    line-height: 1.4;
  }
</style>
