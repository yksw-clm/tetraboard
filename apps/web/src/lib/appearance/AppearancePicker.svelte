<script lang="ts">
  import PremiumBadge from "#lib/premium/PremiumBadge.svelte";
  import {
    appearanceCatalog,
    appearanceFamilies,
    appearanceFamilyInfo,
    type AppearanceFamily,
  } from "./catalog";
  import type { CurrentAppearance } from "./current.svelte";
  import FitText from "@tetraboard/ui/FitText";
  import type { StoneFamily } from "@tetraboard/stone-ui/look";
  import StoneSwatch from "./StoneSwatch.svelte";
  import ShogiSwatch from "./ShogiSwatch.svelte";
  import { onDestroy } from "svelte";

  let {
    current,
    families = appearanceFamilies,
    compact = false,
  }: {
    current: CurrentAppearance;
    families?: readonly AppearanceFamily[];
    compact?: boolean;
  } = $props();
  const uid = $props.id();
  let message = $state<{ family: AppearanceFamily; premiumName?: string }>();
  let selection = 0;
  // 閉じたら、待っている保存をすぐ送る。
  onDestroy(() => current.flush());

  async function select(family: AppearanceFamily, index: number) {
    const { id, name, tier } = appearanceCatalog[family][index]!;
    message = undefined;
    if (current.appearance[family] === id) return;
    const attempt = ++selection;
    if (tier === "premium" && !current.premium) {
      message = { family, premiumName: name };
      return;
    }
    if (!(await current.choose(family, id)) && attempt === selection) message = { family };
  }

  function move(event: KeyboardEvent, family: AppearanceFamily, index: number) {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (!step) return;
    event.preventDefault();
    const count = appearanceCatalog[family].length;
    const next = (index + step + count) % count;
    const buttons =
      event.currentTarget instanceof HTMLElement
        ? event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
        : undefined;
    buttons?.[next]?.focus();
    void select(family, next);
  }
</script>

<svelte:window onpagehide={() => current.flush()} />

{#if current.canSave}
  {#each families as family, index (family)}
    {@const info = appearanceFamilyInfo[family]}
    <h3 class:following={index > 0} id={`${uid}-${family}`}>{info.games}</h3>
    <div class="choices" class:compact role="radiogroup" aria-labelledby={`${uid}-${family}`}>
      {#each appearanceCatalog[family] as { id, name, tier }, index (id)}
        {@const checked = current.appearance[family] === id}
        {@const locked = tier === "premium" && !current.premium}
        <button
          type="button"
          role="radio"
          aria-checked={checked}
          tabindex={checked ? 0 : -1}
          onclick={() => select(family, index)}
          onkeydown={(event) => move(event, family, index)}
        >
          {#if info.swatch === "shogi"}
            <ShogiSwatch {id} />
          {:else}
            <StoneSwatch family={family as StoneFamily} {id} cell={info.swatch === "cell"} />
          {/if}
          <span class="caption">
            <span class="name"><FitText text={name} wrap /></span>
            {#if locked}<PremiumBadge />{/if}
          </span>
          {#if checked}<span class="check" aria-hidden="true">✓</span>{/if}
        </button>
      {/each}
    </div>
    {#if message?.family === family}
      <p class="message" role="status">
        {#if message.premiumName}
          {message.premiumName}は Premium の特典です。
          <a href="/premium">Premium について</a>
        {:else}
          保存できませんでした。もう一度選んでください。
        {/if}
      </p>
    {/if}
  {/each}
  <p class="note">
    <span>変わるのは自分の画面だけです。</span><wbr /><span>相手の画面は変わりません。</span>
  </p>
{/if}

<style>
  h3 {
    margin: 0 0 var(--s2);
    font-size: var(--fs-label);
  }
  h3.following {
    margin-top: var(--s3);
  }
  .choices {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--s2);
  }
  button {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--s1);
    min-width: 0;
    padding: var(--s2);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-chip);
    background: var(--c-surface);
    color: var(--c-text);
    font: inherit;
    font-size: var(--fs-label);
    cursor: pointer;
  }
  button[aria-checked="true"] {
    border-color: var(--c-accent);
    box-shadow: inset 0 0 0 1px var(--c-accent);
  }
  .check {
    position: absolute;
    inset: var(--s2) var(--s2) auto auto;
    padding-inline: var(--s1);
    border-radius: var(--r-chip);
    background: var(--c-surface);
    color: var(--c-accent);
  }
  .caption {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 2px var(--s1);
  }
  .name {
    min-width: 0;
    max-width: 100%;
    --fit-base: var(--fs-label);
  }
  .note,
  .message {
    margin: var(--s2) 0 0;
    color: var(--c-muted);
    font-size: var(--fs-label);
    text-wrap: pretty;
    line-break: strict;
  }
  .note span {
    display: inline-block;
    max-width: 100%;
  }
  .message a {
    white-space: nowrap;
    color: var(--c-accent);
  }
  @media (min-width: 600px) {
    .choices:not(.compact) {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
  @media (max-width: 1023px) {
    .compact {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
    .compact button {
      padding: var(--s1);
      --premium-badge-font-size: 10px;
      --premium-badge-padding: 1px var(--s1);
    }
  }
</style>
