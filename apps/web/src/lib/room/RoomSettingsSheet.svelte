<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import Sheet from "@tetraboard/ui/Sheet";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import type { RoomSnapshot } from "@tetraboard/realtime-api";
  import { untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { roomSettings } from "#lib/games/shared/room-settings.ts";
  import { lobbyGame, type LobbyMode } from "#lib/lobby/catalog.ts";
  import { validRoomName } from "#lib/lobby/room-name.ts";
  import RoomSettingsFields from "#lib/lobby/RoomSettingsFields.svelte";
  import type { UpdateSettingsCommand } from "./connection";

  let {
    snapshot,
    keyboard,
    close,
    update,
  }: {
    snapshot: RoomSnapshot;
    keyboard: boolean;
    close: () => void;
    update: (command: UpdateSettingsCommand) => Promise<boolean>;
  } = $props();

  const desktop = new MediaQuery("min-width: 1024px");
  const Overlay = $derived(desktop.current ? Dialog : Sheet);
  const game = $derived(lobbyGame(snapshot.gameId));
  const settings = $derived(roomSettings(snapshot.gameId, snapshot.settings));

  let name = $state(untrack(() => snapshot.name));
  let mode = $state<LobbyMode>(untrack(() => settings?.mode ?? "singles"));
  let threePlayerAttackProhibited = $state(
    untrack(() => settings?.threePlayerAttackProhibited ?? true),
  );
  let main = $state(untrack(() => (settings?.timeControl.mainMs ?? 0) / 60_000));
  let byoyomi = $state(untrack(() => (settings?.timeControl.byoyomiMs ?? 0) / 1_000));
  let invalidName = $derived(!validRoomName(name, { allowBlank: false }));
  let busy = $state(false);
  let error = $state(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || invalidName || !settings) return;
    busy = true;
    error = false;
    try {
      if (
        await update({
          type: "updateSettings",
          name,
          settings: {
            ...settings,
            ...(settings.mode === undefined ? {} : { mode }),
            ...(game?.id === "four-shogi" ? { threePlayerAttackProhibited } : {}),
            timeControl: {
              mainMs: Math.round(main * 60_000),
              byoyomiMs: Math.round(byoyomi * 1_000),
            },
          },
        })
      )
        close();
      else error = true;
    } catch {
      error = true;
    } finally {
      busy = false;
    }
  }
</script>

{#if game && settings}
  <Overlay
    label="ルームの設定"
    {busy}
    {close}
    focusTarget={keyboard ? ".room-settings input" : ".room-settings"}
  >
    <form class="room-settings" tabindex="-1" onsubmit={submit}>
      <div>
        <h2>ルームの設定</h2>
        <p>モードや持ち時間を変えると準備完了が外れます</p>
      </div>
      <RoomSettingsFields
        modes={game.modes}
        showThreePlayerAttack={game.id === "four-shogi"}
        bind:threePlayerAttackProhibited
        {invalidName}
        bind:name
        bind:mode
        bind:main
        bind:byoyomi
      />
      {#if error}<p role="alert">設定を変えられませんでした。</p>{/if}
      <SheetActions>
        <Button type="submit" variant="primary" size="large" disabled={busy || invalidName}>
          この設定にする
        </Button>
        <Button variant="ghost" onclick={close} disabled={busy}>やめる</Button>
      </SheetActions>
    </form>
  </Overlay>
{/if}

<style>
  .room-settings {
    display: grid;
    gap: var(--s3);
    padding: var(--s4);
    --sheet-actions-bleed: calc(2 * var(--s4));
  }
  @media (max-width: 1023px) {
    .room-settings {
      padding-block: 0;
    }
  }
  .room-settings:focus {
    outline: none;
  }
  h2 {
    margin: 0;
    font-size: var(--fs-heading);
  }
  p {
    margin: 0;
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  p[role="alert"] {
    color: var(--c-danger);
    font-size: var(--fs-note);
  }
</style>
