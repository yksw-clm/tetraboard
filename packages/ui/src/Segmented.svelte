<script lang="ts" generics="T extends string | number">
  let {
    name,
    options,
    value = $bindable(),
  }: {
    name: string;
    options: readonly { value: T; label: string; disabled?: boolean }[];
    value: T | undefined;
  } = $props();
  const selected = $derived(options.findIndex((option) => option.value === value));
</script>

<div class="segments" style:--segment-count={options.length} style:--segment-index={selected}>
  {#if selected >= 0}
    <div class="track" aria-hidden="true"><div class="indicator"></div></div>
  {/if}
  {#each options as option (option.value)}
    <label data-focus-ring>
      <input
        type="radio"
        {name}
        value={option.value}
        disabled={option.disabled}
        bind:group={value}
      />
      <span>{option.label}</span>
    </label>
  {/each}
</div>

<style>
  .segments {
    --segment-gap: var(--s1);
    --segment-radius: calc(var(--r-button) - var(--segment-gap));
    position: relative;
    display: grid;
    grid-template-columns: repeat(var(--segment-count), minmax(0, 1fr));
    gap: var(--segment-gap);
    padding: var(--segment-gap);
    border-radius: var(--r-button);
    background: var(--c-chip);
  }
  .track {
    position: absolute;
    inset: var(--segment-gap);
    pointer-events: none;
  }
  .indicator {
    /* 札の幅と、隣の札までの距離にそれぞれ隙間を含める。 */
    width: calc((100% + var(--segment-gap)) / var(--segment-count) - var(--segment-gap));
    height: 100%;
    border-radius: var(--segment-radius);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
    transform: translateX(calc(var(--segment-index) * (100% + var(--segment-gap))));
    transition: transform var(--dur-base) var(--ease-move);
  }
  label {
    position: relative;
    border-radius: var(--segment-radius);
  }
  input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }
  span {
    display: grid;
    place-items: center;
    min-height: var(--control-sm);
    padding-inline: var(--s2);
    text-align: center;
    font-size: var(--fs-body);
  }
  input:checked + span {
    font-weight: var(--fw-strong);
  }
  input:disabled {
    cursor: default;
  }
  input:disabled + span {
    color: var(--c-muted);
  }
</style>
