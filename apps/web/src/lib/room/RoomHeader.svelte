<script lang="ts">
  import { MediaQuery } from "svelte/reactivity";
  import FitText from "@tetraboard/ui/FitText";
  import Button from "@tetraboard/ui/Button";
  import Menu from "@tetraboard/ui/Menu";
  import { settings } from "#lib/settings/settings.svelte.ts";
  import type { Snippet } from "svelte";
  import type { GameView } from "./game-view";

  let {
    header,
    roomName,
    roomId,
    waiting,
    waitingSubtitle,
    layoutClass,
    home,
    appearance,
    report,
    rules,
    tutorial,
    soundMenu = false,
    share,
    shareLabel = "共有",
    shareIconPath = "M6 11v9h12v-9M12 16V3m0 0-4 4m4-4 4 4",
    shareAriaLabel = "友達を呼ぶ",
    chat,
    unread = false,
    homeLabel = "退室",
    homeDisabled = false,
    homeIcon,
    rightLabel,
    mobileSubtitle,
    marks,
  }: {
    roomName?: string;
    header: GameView["header"];
    roomId: string;
    waiting: boolean;
    waitingSubtitle: string;
    layoutClass?: string;
    home: () => void;
    share?: () => void;
    shareLabel?: string;
    shareIconPath?: string;
    shareAriaLabel?: string;
    appearance?: { label: string; open: () => void };
    report?: () => void;
    rules?: () => void;
    tutorial?: () => void;
    soundMenu?: boolean;
    chat?: () => void;
    unread?: boolean;
    homeLabel?: string;
    /** 退室の途中など、押せなくするとき。 */
    homeDisabled?: boolean;
    homeIcon?: Snippet;
    rightLabel?: string;
    mobileSubtitle?: string;
    marks?: Snippet;
  } = $props();
  const { title, subtitle, chips, icon } = $derived(header);
  const mobile = new MediaQuery("max-width: 1023px");
  let wrapped = $state(false);
</script>

{#snippet exitIcon()}
  <svg class="header-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 5h6v14h-6M14 12H4m0 0 4-4m-4 4 4 4" />
  </svg>
{/snippet}
{#snippet moreIcon()}
  <svg class="header-icon more-icon" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="5" cy="12" r="1.5" />
    <circle cx="12" cy="12" r="1.5" />
    <circle cx="19" cy="12" r="1.5" />
  </svg>
{/snippet}
{#snippet menu(mobile: boolean)}
  <Menu side="below" label="対局のメニュー">
    {#snippet trigger(attributes)}
      <Button
        variant={mobile ? "ghost" : "default"}
        size="icon"
        aria-label="メニュー"
        {...attributes}
      >
        {@render moreIcon()}
      </Button>
    {/snippet}
    {#snippet children(close)}
      {#if rules}
        <Button
          variant="menu"
          aria-haspopup="dialog"
          onclick={() => {
            close(true);
            rules?.();
          }}
        >
          ルールと遊び方
        </Button>
      {/if}
      {#if tutorial}
        <Button
          variant="menu"
          onclick={() => {
            close(true);
            tutorial?.();
          }}
        >
          動かし方を教わる
        </Button>
      {/if}
      {#if soundMenu}
        <Button
          variant="menu"
          onclick={() => {
            settings.toggleSound();
            close(true);
          }}
        >
          {settings.sound === "off" ? "効果音をオンにする" : "効果音をオフにする"}
        </Button>
      {/if}
      {#if appearance}
        <Button
          variant="menu"
          aria-haspopup="dialog"
          onclick={() => {
            close(true);
            appearance?.open();
          }}
        >
          {appearance.label}
        </Button>
      {/if}
      {#if report}
        <Button
          variant="menu"
          onclick={() => {
            close(true);
            report?.();
          }}
        >
          通報
        </Button>
      {/if}
    {/snippet}
  </Menu>
{/snippet}

<header class={layoutClass} class:with-menu={soundMenu || appearance || report || rules}>
  <div class="desktop exit">
    <Button disabled={homeDisabled} onclick={home}>
      {@render (homeIcon ?? exitIcon)()}{homeLabel}
    </Button>
  </div>
  <div class="mobile">
    <Button
      variant="ghost"
      size="icon"
      aria-label={homeLabel}
      disabled={homeDisabled}
      onclick={home}
    >
      {@render (homeIcon ?? exitIcon)()}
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
    <h1>
      <FitText
        text={roomName ?? title}
        minimum={mobile.current ? 11 : 0}
        wrap={mobile.current}
        bind:wrapped
      />
    </h1>
    {#if roomName}<span class="desktop game-title">{title}</span>{/if}
    {#if marks}<span class="desktop">{@render marks()}</span>{/if}
    <!-- 副題は幅が足りないと末尾が省かれるので、局のルールの例外は先頭に置く（ADR 0196 の決定 6）。 -->
    {#if !wrapped}<span class="mobile">
        {#if marks}<span class="mobile-marks">
            {@render marks()}
          </span>{/if}{#if !waiting && header.subtitlePrefix}{header.subtitlePrefix}・{/if}{mobileSubtitle ??
          (waiting ? `ルーム ${roomId}・${waitingSubtitle}` : subtitle)}
      </span>{/if}
  </div>
  {#each chips as chip (chip)}
    <span class="desktop header-chip">{chip}</span>
  {/each}
  {#if rightLabel || share}<span class="desktop room-number">
      {rightLabel ?? `ルーム ${roomId}`}
    </span>{/if}
  {#if chat}
    <div class="mobile chat-button">
      <Button
        variant="ghost"
        size="icon"
        aria-label={unread ? "チャット（新着あり）" : "チャット"}
        onclick={chat}
      >
        <svg class="header-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 5h16v11H9l-5 4z" />
        </svg>
      </Button>
      {#if unread}<span class="unread" aria-hidden="true"></span>{/if}
    </div>
  {/if}
  {#if soundMenu || appearance || report || rules}
    <div class="desktop menu-anchor" class:menu-at-end={!share && !rightLabel}>
      {@render menu(false)}
    </div>
    <div class="mobile menu-anchor">{@render menu(true)}</div>
  {/if}
  {#if share}
    <div class="desktop">
      <Button aria-label={shareAriaLabel} onclick={share}>{shareLabel}</Button>
    </div>
    <div class="mobile">
      <Button variant="ghost" size="icon" aria-label={shareAriaLabel} onclick={share}>
        <svg class="header-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d={shareIconPath} />
        </svg>
      </Button>
    </div>
  {/if}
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
  .with-menu {
    position: relative;
    z-index: 3;
  }
  /* メニューは「…」のボタンの右端にそろえて、その下に開く。 */
  .menu-anchor {
    position: relative;
    --menu-inset-end: 0px;
    --menu-width: max-content;
  }
  .menu-at-end {
    margin-inline-start: auto;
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
  .chat-button {
    position: relative;
  }
  .unread {
    position: absolute;
    inset: var(--s1) var(--s1) auto auto;
    width: var(--chat-dot);
    height: var(--chat-dot);
    border: var(--bw) solid var(--c-surface);
    border-radius: var(--r-pill);
    background: var(--c-danger);
    pointer-events: none;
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
  .more-icon {
    fill: currentColor;
    stroke: none;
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
  .game-title {
    flex: none;
    white-space: nowrap;
  }
  .heading h1 {
    min-width: 0;
    --fit-base: var(--title-size);
    margin: 0;
    font-size: var(--title-size);
    line-height: 1.25;
    white-space: nowrap;
  }
  .heading span,
  .room-number {
    color: var(--c-muted);
  }
  .mobile-marks {
    margin-inline-end: var(--s1);
    vertical-align: 1px;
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
      --fit-base: var(--mobile-heading);
      font-size: var(--mobile-heading);
    }
    .heading > .mobile {
      display: block;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-size: var(--fs-small);
    }
  }
</style>
