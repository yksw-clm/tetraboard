<script lang="ts">
  import type { ChatMessage } from "@tetraboard/realtime-api";
  import Avatar from "@tetraboard/ui/Avatar";
  import { overlayMotion } from "@tetraboard/ui/motion";
  import FitText from "@tetraboard/ui/FitText";
  import { avatarImage } from "#lib/profile/avatars.ts";
  import { playerProfile, type PlayerProfile } from "#lib/profile/players.ts";
  import { stampText } from "./stamps.ts";

  let {
    message,
    open,
    players,
  }: { message: ChatMessage; open: () => void; players?: ReadonlyMap<string, PlayerProfile> } =
    $props();
  const { name, avatar } = $derived(playerProfile(message.playerId, players));
  const body = $derived(message.kind === "text" ? message.text : stampText(message.stamp));
</script>

<div class="placement">
  <button
    type="button"
    aria-label={"チャットを開く: " + name + " " + body}
    onclick={open}
    transition:overlayMotion|global={{ motion: "top", duration: "base" }}
  >
    <Avatar {...avatarImage(avatar)} />
    <strong><FitText text={name} /></strong>
    <span class="preview">{body}</span>
  </button>
</div>

<style>
  .placement {
    position: fixed;
    inset: 0 0 auto;
    height: var(--top-height);
    z-index: var(--chat-toast-layer);
    /* grid だと、折り返さない本文の幅で列が広がり、画面からはみ出す。 */
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
  }
  button {
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: var(--s2);
    width: min(calc(100% - var(--s4)), var(--chat-toast-width));
    min-width: 0;
    height: min(var(--control), calc(100% - var(--s1)));
    padding-inline: var(--s2);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    color: var(--c-text);
    background: var(--c-surface);
    box-shadow: var(--shadow-overlay);
    font-size: var(--fs-label);
    text-align: start;
    cursor: pointer;
    --avatar-size: var(--chat-toast-avatar);
    --fit-base: var(--fs-label);
  }
  strong {
    min-width: 0;
    white-space: nowrap;
  }
  .preview {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  @media (min-width: 1024px) {
    .placement {
      inset-inline-end: var(--side-width);
    }
  }
</style>
