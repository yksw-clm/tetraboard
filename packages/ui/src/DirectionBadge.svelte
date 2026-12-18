<script lang="ts">
  let { direction }: { direction: string } = $props();
</script>

<span class="direction">{direction}</span>

<style>
  .direction {
    position: absolute;
    left: 50%;
    bottom: 0;
    transform: translate(-50%, 16%);
    width: var(--badge-size);
    height: var(--badge-size);
    display: grid;
    place-items: center;
    border: var(--bw-badge) solid var(--c-surface);
    border-radius: 50%;
    color: var(--c-surface);
    background: var(--c-direction);
    font-size: var(--badge-font);
    font-weight: var(--fw-text);
    line-height: 1;
  }
</style>
