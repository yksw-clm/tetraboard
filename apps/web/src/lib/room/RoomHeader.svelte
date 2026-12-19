<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import type { GameView } from "./game-view";

  let {
    header,
    roomId,
    waiting,
    waitingSubtitle,
    layoutClass,
    home,
    copyError = $bindable(),
  }: {
    header: GameView["header"];
    roomId: string;
    waiting: boolean;
    waitingSubtitle: string;
    layoutClass?: string;
    home: () => void;
    copyError: boolean;
  } = $props();
  const { title, subtitle, chips, icon } = $derived(header);
  let copied = $state(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(location.href);
      copied = true;
      copyError = false;
    } catch {
      copyError = true;
    }
  }
</script>

{#snippet exitIcon()}
  <svg class="header-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 5h6v14h-6M14 12H4m0 0 4-4m-4 4 4 4" />
  </svg>
{/snippet}
<header class={layoutClass}>
  <div class="desktop exit">
    <Button onclick={home}>{@render exitIcon()}退室</Button>
  </div>
  <div class="mobile">
    <Button variant="ghost" size="icon" aria-label="トップへ" onclick={home}>
      {@render exitIcon()}
    </Button>
  </div>
  <span class="desktop divider" aria-hidden="true"></span>
  <span
    class="icon"
    aria-hidden="true"
    style:--icon-light={icon?.[0]}
    style:--icon-dark={icon?.[1]}
    style:--icon-cell={icon?.[2]}
  >
    <i></i><i></i><i></i><i></i>
  </span>
  <div class="heading">
    <h1>{title}</h1>
    <span class="mobile">{waiting ? `ルーム ${roomId}・${waitingSubtitle}` : subtitle}</span>
  </div>
  {#each chips as chip (chip)}
    <span class="desktop header-chip">{chip}</span>
  {/each}
  <span class="desktop room-number">ルーム {roomId}</span>
  <div class="desktop"><Button onclick={copy}>{copied ? "コピーしました" : "共有"}</Button></div>
  <div class="mobile">
    <Button
      variant="ghost"
      size="icon"
      aria-label={copied ? "URL をコピーしました" : "共有"}
      onclick={copy}
    >
      <svg class="header-icon" viewBox="0 0 24 24" aria-hidden="true">
        {#if copied}<path d="m5 12 4 4L19 6" />
        {:else}<path d="M6 11v9h12v-9M12 16V3m0 0-4 4m4-4 4 4" />{/if}
      </svg>
    </Button>
  </div>
</header>

<style>
  header {
    --header-chip-height: 22px;
    --header-icon: 28px;
    --mobile-icon: 34px;
    --mobile-heading: 17px;
    --title-size: 16px;
  }
  header {
    --control: var(--control-sm);
    height: var(--top-height);
    display: flex;
    align-items: center;
    gap: var(--s2);
    padding-inline: var(--s3);
    background: var(--c-surface);
    border-bottom: var(--bw) solid var(--c-border);
    font-size: var(--fs-label);
  }
  .mobile {
    display: none;
  }
  .divider {
    width: var(--bw);
    height: var(--s5);
    background: var(--c-border);
    margin-inline: var(--s1);
  }
  .exit :global(button) {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .header-chip {
    display: inline-flex;
    align-items: center;
    height: var(--header-chip-height);
    padding-inline: var(--s2);
    border-radius: var(--r-chip);
    background: var(--c-chip);
    color: var(--c-chip-text);
    font-size: var(--fs-small);
    font-weight: var(--fw-ui);
    white-space: nowrap;
  }
  .room-number {
    margin-left: auto;
    white-space: nowrap;
  }
  .header-icon {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .icon {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--bw-strong);
    padding: 3px;
    width: var(--header-icon);
    height: var(--header-icon);
    flex: none;
    border-radius: var(--r-chip);
    background: linear-gradient(
      135deg,
      var(--icon-light, var(--c-border)),
      var(--icon-dark, var(--c-border))
    );
  }
  .icon i {
    background: var(--icon-cell, var(--c-surface));
    border-radius: var(--bw-strong);
  }
  .heading {
    display: flex;
    align-items: center;
    gap: var(--s2);
    min-width: 0;
  }
  .heading h1 {
    margin: 0;
    font-size: var(--title-size);
    line-height: 1.25;
    white-space: nowrap;
  }
  .heading span,
  .room-number {
    color: var(--c-muted);
  }
  @media (max-width: 1023px) {
    header {
      --control: unset;
      padding-inline: var(--s2);
      font-size: var(--fs-body);
    }
    .icon {
      width: var(--mobile-icon);
      height: var(--mobile-icon);
      padding: var(--s1);
    }
    .header-icon {
      width: var(--s6);
      height: var(--s6);
    }
    .desktop {
      display: none;
    }
    .mobile {
      display: block;
    }
    .heading {
      flex: 1;
      display: block;
      line-height: 1.25;
    }
    .heading h1 {
      font-size: var(--mobile-heading);
    }
    .heading span {
      display: block;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-size: var(--fs-small);
    }
  }
</style>
