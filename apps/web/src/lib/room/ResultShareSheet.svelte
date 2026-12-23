<script lang="ts">
  import { onMount, type ComponentProps } from "svelte";
  import type { LastMatch } from "@tetraboard/realtime-api";
  import Segmented from "@tetraboard/ui/Segmented";
  import ShareSheet from "@tetraboard/ui/ShareSheet";
  import { lobbyGame } from "#lib/lobby/catalog.ts";
  import { resultShareText } from "./result-share.ts";

  let {
    match,
    gameId,
    rated,
    tournament,
    invite,
  }: {
    match: LastMatch;
    gameId: string;
    rated: boolean;
    tournament: boolean;
    invite: ComponentProps<typeof ShareSheet>;
  } = $props();

  let mode = $state("result");
  const options = [
    { value: "result", label: "この対局の結果" },
    { value: "room", label: "ルームに呼ぶ" },
  ];
  const result = $derived({
    lead:
      match.yourSeat === null
        ? "棋譜の URL を送ります。"
        : "順位と棋譜の URL を送ります。名前は入りません。",
    text: resultShareText({
      ...match,
      gameName: lobbyGame(gameId)?.name ?? gameId,
      rated,
      tournament,
    }),
    url: match.publicId === null ? null : location.origin + "/matches/" + match.publicId,
    xLabel: "結果を X で共有",
    copyLabel: "棋譜の URL をコピー",
    xPrimary: true,
    close: invite.close,
  });
  let delayed = $state(false);
  onMount(() => {
    const timer = setTimeout(() => (delayed = true), 20000);
    return () => clearTimeout(timer);
  });
</script>

<ShareSheet {...mode === "result" ? result : invite} label="共有">
  {#snippet controls()}
    <Segmented name="share" {options} bind:value={mode} />
  {/snippet}
  {#snippet pending()}
    <span role="status" class:saving={!delayed}>
      {delayed
        ? "棋譜の保存に時間がかかっています。少し待ってから開き直してください。"
        : "棋譜を保存しています…"}
    </span>
  {/snippet}
</ShareSheet>

<style>
  .saving {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  .saving::before {
    content: "";
    width: 1em;
    height: 1em;
    border: var(--bw-strong) solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: spin 1s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(1turn);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .saving::before {
      animation: none;
    }
  }
</style>
