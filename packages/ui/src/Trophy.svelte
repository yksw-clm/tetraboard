<script lang="ts">
  let { muted = false }: { muted?: boolean } = $props();
</script>

<svg viewBox="0 0 24 24" aria-hidden="true" class:muted>
  <path
    d="M7 6H4v2a4 4 0 0 0 4 4m9-6h3v2a4 4 0 0 1-4 4m-4 2v4"
    fill="none"
    stroke="var(--trophy-stroke)"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
  <path
    d="M7 4h10v5a5 5 0 1 1-10 0zM9 18h6l1 2H8z"
    fill="var(--trophy-fill)"
    stroke="var(--trophy-stroke)"
    stroke-width="1.5"
    stroke-linejoin="round"
  />
</svg>

<style>
  svg {
    --trophy-fill: var(--c-crown);
    --trophy-stroke: var(--c-gold-text);
    width: var(--trophy-size, 1em);
    height: var(--trophy-size, 1em);
    flex: none;
  }
  .muted {
    --trophy-fill: var(--c-border);
    --trophy-stroke: var(--c-muted);
  }
</style>
