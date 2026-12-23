<script lang="ts">
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import Avatar from "@tetraboard/ui/Avatar";
  import Button from "@tetraboard/ui/Button";
  import FitText from "@tetraboard/ui/FitText";
  import Menu from "@tetraboard/ui/Menu";
  import { avatarImage, type AvatarRef } from "#lib/profile/avatars.ts";
  import RatingBadge from "#lib/rated/RatingBadge.svelte";
  import type { RatedRoomInfo } from "@tetraboard/realtime-api";

  let {
    accountId,
    name,
    avatar,
    premium,
    handle,
    message,
    side,
    newTab,
    cpu,
    rating,
    ratingUrl,
    disabled = false,
  }: {
    accountId?: string;
    name: string;
    avatar?: AvatarRef;
    premium?: boolean;
    handle?: string | null;
    message?: string;
    side: "above" | "below";
    newTab: boolean;
    cpu?: string;
    rating?: RatedRoomInfo["seats"][number];
    ratingUrl?: string;
    disabled?: boolean;
  } = $props();

  type PublicRating = { rating: number; games: number };
  let loading = $state(false);
  let fetchedRating = $state<PublicRating | null>(null);
  const shownRating = $derived(rating ?? fetchedRating);

  async function loadRating() {
    if (!ratingUrl || loading || fetchedRating) return;
    loading = true;
    try {
      const response = await fetch(ratingUrl);
      if (response.ok) fetchedRating = (await response.json()) as PublicRating | null;
    } catch {
      // レートの行だけを省く。
    } finally {
      loading = false;
    }
  }

  let anchorEnd = $state(0);
  let boundsStart = $state(0);
  let boundsEnd = $state(0);
  let triggerButton: HTMLButtonElement;

  /** メニューを切り取る、いちばん近い祖先（結果のダイアログなど）。なければ画面。 */
  function clipBounds(element: HTMLElement) {
    for (let node = element.parentElement; node; node = node.parentElement) {
      if (getComputedStyle(node).overflowX !== "visible") {
        const { left, right } = node.getBoundingClientRect();
        return { start: left, end: right };
      }
    }
    return { start: 0, end: document.documentElement.clientWidth };
  }

  function measure() {
    anchorEnd = triggerButton.getBoundingClientRect().right;
    const bounds = clipBounds(triggerButton);
    boundsStart = bounds.start;
    boundsEnd = bounds.end;
  }
</script>

<svelte:window onresize={() => triggerButton && measure()} />

<div
  class="anchor"
  style:--anchor-end={`${anchorEnd}px`}
  style:--bounds-start={`${boundsStart}px`}
  style:--bounds-end={`${boundsEnd}px`}
>
  <Menu {side} {disabled} label="プレイヤー" padding="panel">
    {#snippet trigger(attributes)}
      <button
        type="button"
        aria-label={cpu ? `${name}（CPU）` : premium ? `${name}（Premium）` : name}
        {disabled}
        bind:this={triggerButton}
        {...attributes}
        onclick={(event) => {
          measure();
          const opening = !attributes["aria-expanded"];
          attributes.onclick?.(event);
          if (opening) void loadRating();
        }}
      ></button>
    {/snippet}
    {#snippet children(close)}
      <div class="player">
        <Avatar ringSpace {premium} kind={cpu ? "cpu" : "human"} {...avatarImage(avatar)} />
        <div class="identity">
          <FitText text={name} wrap />
          <PremiumNameSuffix premium={premium && !cpu} />
          {#if handle}<small>@{handle}</small>{/if}
          {#if cpu}<small>{cpu}</small>{/if}
        </div>
      </div>
      {#if message && !cpu}<p class="message">{message}</p>{/if}
      {#if shownRating}
        <div class="rating"><RatingBadge rating={shownRating} /></div>
      {:else if loading}
        <div class="rating loading" aria-hidden="true">&nbsp;</div>
      {/if}
      {#if accountId}
        <Button
          variant="menu"
          href={`/users/${encodeURIComponent(accountId)}`}
          target={newTab ? "_blank" : undefined}
          rel={newTab ? "noopener" : undefined}
          onclick={() => close(true)}
        >
          プレイヤーページを見る
        </Button>
      {/if}
    {/snippet}
  </Menu>
</div>

<style>
  .anchor {
    /* 切り取る祖先（なければ画面）の左右に --s4 ずつ空けて収める。 */
    --menu-width: min(
      var(--app-menu-width),
      calc(var(--bounds-end) - var(--bounds-start) - 2 * var(--s4))
    );
    --menu-inset-end: calc(
      var(--anchor-end) -
        clamp(
          var(--bounds-start) + var(--menu-width) + var(--s4),
          var(--anchor-end),
          var(--bounds-end) - var(--s4)
        )
    );
    --menu-offset: var(--s1);
  }
  button {
    position: absolute;
    inset: 0;
    width: 100%;
    border: 0;
    border-radius: var(--r-panel);
    background: transparent;
    cursor: pointer;
  }
  .player {
    display: flex;
    align-items: center;
    gap: var(--s1);
    margin-bottom: var(--s2);
    --avatar-size: var(--app-avatar-size);
  }
  .identity {
    min-width: 0;
    flex: 1;
  }
  .player:last-child {
    margin-bottom: 0;
  }
  .message {
    margin: 0 0 var(--s2);
    font-size: var(--fs-note);
    overflow-wrap: anywhere;
  }
  .rating {
    display: flex;
    padding: var(--s2) var(--s3);
    border-radius: var(--r-chip);
    background: var(--c-row);
    font-weight: var(--fw-strong);
  }
  .rating:not(:last-child) {
    margin-bottom: var(--s2);
  }
  .rating.loading {
    visibility: hidden;
  }
  small {
    color: var(--c-muted);
    font-size: var(--fs-label);
    overflow-wrap: anywhere;
  }
</style>
