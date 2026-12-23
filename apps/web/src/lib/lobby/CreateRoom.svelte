<script lang="ts">
  import { playingElsewhereMessage, playingRoomHref } from "#lib/room/playing-elsewhere.ts";
  import type { PlayingElsewhere } from "#lib/room-api.ts";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import Button from "@tetraboard/ui/Button";
  import ChoiceGroup from "@tetraboard/ui/ChoiceGroup";
  import Segmented from "@tetraboard/ui/Segmented";
  import Dialog from "@tetraboard/ui/Dialog";
  import Sheet from "@tetraboard/ui/Sheet";
  import { untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { modeHints, modeLabels as modes } from "../games/shared/mode";
  import { timeOptionLabel } from "../games/shared/time-control";
  import { validRoomName } from "./room-name";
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
  const minutes = [0, 1, 3, 5, 10];
  const seconds = [0, 10, 30];

  let name = $state(untrack(() => initialName));
  let invalidName = $derived(!validRoomName(name));
  let mode = $state<LobbyMode>("singles");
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
        lobbySettings(game, mode, { mainMs: main * 60_000, byoyomiMs: byoyomi * 1_000 }),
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
    <label class="room-name">
      ルーム名
      <input
        type="text"
        name="name"
        bind:value={name}
        aria-invalid={invalidName}
        aria-describedby={invalidName ? "room-name-error" : "room-name-hint"}
      />
    </label>
    {#if invalidName}
      <p id="room-name-error" role="alert">
        ルーム名は20文字までです。改行、制御文字、URLは使えません。
      </p>
    {:else}
      <p class="name-hint" id="room-name-hint">
        20文字まで。一覧に出ます。空にすると「{initialName}」になります。
      </p>
    {/if}
    {#if game.modes.length > 1}
      <fieldset>
        <legend>モード</legend>
        <Segmented
          name="mode"
          options={game.modes.map((value) => ({ value, label: modes[value] }))}
          bind:value={mode}
        />
        <p class="hint">
          {modeHints[mode]}
        </p>
      </fieldset>
    {/if}
    <fieldset>
      <legend>持ち時間</legend>
      <ChoiceGroup
        name="main"
        options={minutes.map((value) => ({
          value,
          label: timeOptionLabel("main", value * 60_000),
          disabled: value === 0 && byoyomi === 0,
        }))}
        bind:value={main}
      />
    </fieldset>
    <fieldset>
      <legend>秒読み</legend>
      <ChoiceGroup
        name="byoyomi"
        options={seconds.map((value) => ({
          value,
          label: timeOptionLabel("byoyomi", value * 1_000),
          disabled: value === 0 && main === 0,
        }))}
        bind:value={byoyomi}
      />
    </fieldset>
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
  .room-name {
    display: grid;
    gap: var(--s1);
    color: var(--c-muted);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  .room-name input {
    width: 100%;
    min-height: var(--control);
    padding-inline: var(--s3);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    background: var(--c-surface);
    color: var(--c-text);
    font-size: max(var(--input-font-size-min, 0px), var(--fs-body));
    font-weight: var(--fw-ui);
  }
  .room-name input[aria-invalid="true"] {
    border-color: var(--c-danger-border);
  }
  fieldset {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    margin-bottom: var(--s2);
    color: var(--c-muted);
    font-size: var(--fs-label);
    font-weight: var(--fw-strong);
  }
  .name-hint,
  .hint {
    margin: var(--s1) 0 0;
    font-size: var(--fs-small);
    color: var(--c-muted);
  }
  .name-hint {
    margin: 0;
  }
  p[role="alert"] {
    margin: 0;
    color: var(--c-danger);
    font-size: var(--fs-note);
  }
</style>
