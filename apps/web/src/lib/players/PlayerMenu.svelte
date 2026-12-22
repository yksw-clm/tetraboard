<script lang="ts">
  import Avatar from "@tetraboard/ui/Avatar";
  import Button from "@tetraboard/ui/Button";
  import FitText from "@tetraboard/ui/FitText";
  import Menu from "@tetraboard/ui/Menu";
  import { avatarUrl, type AvatarPresetId } from "#lib/profile/avatars.ts";

  let {
    accountId,
    name,
    avatar,
    handle,
    side,
    newTab,
  }: {
    accountId: string;
    name: string;
    avatar: AvatarPresetId;
    handle?: string | null;
    side: "above" | "below";
    newTab: boolean;
  } = $props();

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
  <Menu {side} label="プレイヤー" padding="panel">
    {#snippet trigger(attributes)}
      <button
        type="button"
        aria-label={name}
        bind:this={triggerButton}
        {...attributes}
        onclick={(event) => {
          measure();
          attributes.onclick?.(event);
        }}
      ></button>
    {/snippet}
    {#snippet children(close)}
      <div class="player">
        <Avatar kind="human" image={avatarUrl(avatar)} />
        <div class="identity">
          <FitText text={name} wrap />
          {#if handle}<small>@{handle}</small>{/if}
        </div>
      </div>
      <Button
        variant="menu"
        href={`/users/${encodeURIComponent(accountId)}`}
        target={newTab ? "_blank" : undefined}
        rel={newTab ? "noopener" : undefined}
        onclick={() => close(true)}
      >
        プレイヤーページを見る
      </Button>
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
    gap: var(--s2);
    margin-bottom: var(--s2);
    --avatar-size: var(--app-avatar-size);
  }
  .identity {
    min-width: 0;
    flex: 1;
  }
  small {
    color: var(--c-muted);
    font-size: var(--fs-label);
    overflow-wrap: anywhere;
  }
</style>
