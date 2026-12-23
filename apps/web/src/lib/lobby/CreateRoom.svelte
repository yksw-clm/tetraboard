<script lang="ts">
  import { playingElsewhereMessage, playingRoomHref } from "#lib/room/playing-elsewhere.ts";
  import type { PlayingElsewhere } from "#lib/room-api.ts";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import Sheet from "@tetraboard/ui/Sheet";
  import { untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { validRoomName } from "./room-name";
  import RoomSettingsFields from "./RoomSettingsFields.svelte";
  import GameArt from "./GameArt.svelte";
  import { lobbySettings, type LobbyGame, type LobbyMode } from "./catalog";

  let {
    game,
    initialName,
    keyboard,
    busy,
    close,
    create,
  }: {
    game: LobbyGame;
    initialName: string;
    keyboard: boolean;
    busy: boolean;
    close: () => void;
    create: (
      settings: ReturnType<typeof lobbySettings>,
      name: string,
    ) => Promise<PlayingElsewhere | void>;
  } = $props();

  const desktop = new MediaQuery("min-width: 1024px");
  const Overlay = $derived(desktop.current ? Dialog : Sheet);
  const focusTarget = $derived(keyboard ? ".create-room input:checked" : ".create-room");

  let name = $state(untrack(() => initialName));
  let invalidName = $derived(!validRoomName(name));
  let mode = $state<LobbyMode>("singles");
  let threePlayerAttackProhibited = $state(true);
  let main = $state(5);
  let byoyomi = $state(30);
  let error = $state(false);
  let playingRoomId = $state<string>();

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || invalidName) return;
    error = false;
    playingRoomId = undefined;
    try {
      const result = await create(
        lobbySettings(
          game,
          mode,
          { mainMs: main * 60_000, byoyomiMs: byoyomi * 1_000 },
          threePlayerAttackProhibited,
        ),
        name,
      );
      playingRoomId = result?.roomId;
    } catch {
      error = true;
    }
  }
</script>

<Overlay {busy} label="ルームを作る" {focusTarget} {close}>
  <form class="create-room" tabindex="-1" onsubmit={submit}>
    <div class="heading">
      <div class="art"><GameArt game={game.id} /></div>
      <div>
        <h2>{game.name}</h2>
        <span>{game.seats}人{game.canAddCpu ? "・CPU も入れられます" : ""}</span>
      </div>
    </div>
    <RoomSettingsFields
      modes={game.modes}
      showThreePlayerAttack={game.id === "four-shogi"}
      bind:threePlayerAttackProhibited
      defaultName={initialName}
      {invalidName}
      bind:name
      bind:mode
      bind:main
      bind:byoyomi
    />
    {#if playingRoomId}
      <p role="alert">{playingElsewhereMessage}</p>
      <Button href={playingRoomHref(playingRoomId)}>対局へ戻る</Button>
    {:else if error}<p role="alert">ルームを作れませんでした。</p>{/if}

    <SheetActions>
      <Button type="submit" variant="primary" size="large" disabled={busy || invalidName}>
        ルームを作る
      </Button>
      <Button variant="ghost" onclick={close} disabled={busy}>閉じる</Button>
    </SheetActions>
  </form>
</Overlay>

<style>
  .create-room {
    display: grid;
    gap: var(--s3);
    padding: var(--s4);
    /* フォームも左右に余白を持つので、ボタンの行はダイアログの余白とあわせて 2 つ分はみ出す。 */
    --sheet-actions-bleed: calc(2 * var(--s4));
  }
  @media (max-width: 1023px) {
    .create-room {
      padding-block: 0;
    }
  }
  .create-room:focus {
    outline: none;
  }
  .heading {
    display: flex;
    align-items: center;
    gap: var(--s3);
  }
  .heading h2 {
    margin: 0;
    font-size: var(--fs-heading);
  }
  .heading span {
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .art {
    flex: 0 0 var(--lobby-dialog-art);
    overflow: hidden;
    border-radius: var(--r-chip);
    --lobby-art-ratio: 1;
    --lobby-art-inset: 0;
  }
  p[role="alert"] {
    margin: 0;
    color: var(--c-danger);
    font-size: var(--fs-note);
  }
</style>
