<script lang="ts">
  let { message, note }: { message: string; note?: string } = $props();
</script>

<div class="empty">
  <p>{message}</p>
  {#if note}<span>{note}</span>{/if}
</div>

<style>
  .empty {
    display: grid;
    gap: var(--s1);
    padding: var(--s6) var(--s4);
    border: var(--bw-badge) dashed var(--c-border);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    text-align: center;
  }
  p {
    margin: 0;
    font-weight: var(--fw-strong);
  }
  span {
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
</style>
