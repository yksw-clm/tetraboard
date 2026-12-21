<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAnchorAttributes, HTMLButtonAttributes } from "svelte/elements";

  type Props = {
    children?: Snippet;
    variant?: "default" | "primary" | "danger" | "ghost" | "menu" | "band-primary" | "band";
    /** `compact` は、カードの中に並べる幅のそろった小さめの操作（ルームのカードの「観戦する」「参加する」）。 */
    size?: "default" | "small" | "large" | "icon" | "compact";
  } & (({ href: string } & HTMLAnchorAttributes) | ({ href?: undefined } & HTMLButtonAttributes));

  let {
    children,
    variant = "default",
    size = "default",
    href,
    class: className,
    ...attributes
  }: Props = $props();
  const classes = $derived(["button", variant, size, className]);
  const anchor = $derived(attributes as HTMLAnchorAttributes);
  const button = $derived(attributes as HTMLButtonAttributes);

  function activateLink(event: MouseEvent & { currentTarget: HTMLAnchorElement }) {
    if (anchor["aria-disabled"] === true || anchor["aria-disabled"] === "true") {
      event.preventDefault();
      return;
    }
    if (event.type === "auxclick") anchor.onauxclick?.(event);
    else anchor.onclick?.(event);
  }
</script>

{#if href !== undefined}
  <a {href} class={classes} {...anchor} onclick={activateLink} onauxclick={activateLink}>
    {@render children?.()}
  </a>
{:else}
  <button type="button" class={classes} {...button}>
    {@render children?.()}
  </button>
{/if}

<style>
  .button {
    height: var(--control);
    padding-inline: var(--s4);
    border: var(--bw) solid var(--c-border);
    background: var(--c-surface);
    border-radius: var(--r-button);
    font-weight: var(--fw-ui);
    white-space: nowrap;
    cursor: pointer;
    --button-hover: var(--c-surface-hover);
    --button-pressed: var(--c-surface-pressed);
    transition:
      background-color var(--dur-fast) var(--ease-enter),
      border-color var(--dur-fast) var(--ease-enter),
      transform var(--dur-fast) var(--ease-enter);
  }
  a:where(.button) {
    display: inline-grid;
    place-items: center;
    color: var(--c-text);
    text-decoration: none;
  }
  @media (hover: hover) and (pointer: fine) {
    .button:where(:not(:disabled, [aria-disabled="true"])):hover {
      background: var(--button-hover);
    }
    :is(.primary, .band-primary):where(:not(:disabled, [aria-disabled="true"])):hover {
      border-color: var(--button-hover);
    }
  }
  .button:where(:not(:disabled, [aria-disabled="true"])):active {
    background: var(--button-pressed);
    transform: scale(var(--press-scale));
  }
  :is(.primary, .band-primary):where(:not(:disabled, [aria-disabled="true"])):active {
    border-color: var(--button-pressed);
  }
  .primary {
    --button-hover: var(--c-accent-hover);
    --button-pressed: var(--c-accent-hover);
    background: var(--c-accent);
    border-color: var(--c-accent);
    color: var(--c-surface);
  }
  .band-primary,
  .band {
    font-size: var(--fs-body);
    font-weight: var(--fw-strong);
  }
  .band-primary {
    --button-hover: var(--c-lobby-lime-hover);
    --button-pressed: var(--c-lobby-lime-pressed);
    border-color: var(--c-lobby-lime);
    background: var(--c-lobby-lime);
    color: var(--c-lobby-lime-text);
  }
  .band {
    --button-hover: var(--c-lobby-band-hover);
    --button-pressed: var(--c-lobby-band-pressed);
    border: var(--bw-badge) solid var(--c-lobby-button-border);
    background: transparent;
    color: var(--c-surface);
  }
  .danger {
    --button-hover: var(--c-danger-hover);
    color: var(--c-danger);
    border-color: var(--c-danger-border);
  }
  .menu {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    color: var(--c-text);
    padding-inline: var(--s2);
    --button-hover: var(--c-accent-soft);
    --button-pressed: var(--c-accent-soft-pressed);
  }
  .menu:focus-visible {
    background: var(--button-hover);
  }
  .ghost,
  .menu {
    background: transparent;
    border-color: transparent;
  }
  .small {
    height: var(--control-sm);
    padding-inline: var(--s3);
    font-size: var(--fs-label);
  }
  .compact {
    min-width: var(--button-compact-width);
    padding-inline: var(--s3);
    font-size: var(--fs-note);
    font-weight: var(--fw-strong);
  }
  .large {
    height: var(--control-lg);
  }
  .icon {
    display: inline-grid;
    width: var(--control);
    flex: none;
    place-items: center;
    padding: 0;
  }
  .button:disabled,
  .button[aria-disabled="true"] {
    opacity: var(--disabled-opacity);
    cursor: default;
  }
</style>
