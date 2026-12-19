<script lang="ts">
  let { direction }: { direction: string } = $props();
</script>

<span class="direction">{direction}</span>

<style>
  .direction {
    width: 100%;
    height: 100%;
    display: grid;
    place-items: center;
    border: var(--bw-badge) solid var(--c-surface);
    border-radius: 50%;
    color: var(--c-surface);
    background: var(--c-direction);
    font-size: var(--seat-badge-font);
    font-weight: var(--fw-text);
    line-height: 1;
  }
</style>
