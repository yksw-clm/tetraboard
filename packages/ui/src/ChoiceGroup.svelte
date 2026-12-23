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
</script>

<div class="choices">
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
  .choices {
    --choice-radius: var(--r-pill);
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  label {
    position: relative;
    border-radius: var(--choice-radius);
  }
  input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    /* iPhone の Safari は radio に border-radius: 50% を当て、タップの灰色をその形で描く。
       見た目を部品の既定に任せると角の丸みが上書きされるため、既定の見た目を外して札の形にそろえる。 */
    appearance: none;
    border-radius: inherit;
    opacity: 0;
    cursor: pointer;
  }
  span {
    display: grid;
    pointer-events: none;
    place-items: center;
    min-width: var(--control-lg);
    min-height: var(--control-sm);
    padding-inline: var(--s3);
    border: var(--bw-badge) solid var(--c-border);
    border-radius: inherit;
    background: var(--c-surface);
    font-size: var(--fs-note);
    font-weight: var(--fw-ui);
    --choice-pressed: var(--c-surface-pressed);
    transition:
      background-color var(--dur-fast) var(--ease-enter),
      border-color var(--dur-fast) var(--ease-enter),
      color var(--dur-fast) var(--ease-enter),
      transform var(--dur-fast) var(--ease-enter);
  }
  input:checked + span {
    --choice-pressed: var(--c-accent-soft-pressed);
    border-color: var(--c-accent);
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
  @media (hover: hover) and (pointer: fine) {
    input:enabled:not(:checked):hover + span {
      border-color: var(--c-muted);
    }
  }
  input:enabled:active + span {
    background: var(--choice-pressed);
    transform: scale(var(--press-scale));
  }
  input:disabled {
    cursor: default;
  }
  input:disabled + span {
    background: var(--c-row);
    color: var(--c-muted);
  }
</style>
