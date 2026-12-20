<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import Sheet from "@tetraboard/ui/Sheet";
  import { MediaQuery } from "svelte/reactivity";
  import { timeOptionLabel } from "../games/shared/time-control";
  import GameArt from "./GameArt.svelte";
  import { lobbySettings, type LobbyGame, type LobbyMode } from "./catalog";

  let {
    game,
    keyboard,
    busy,
    close,
    create,
  }: {
    game: LobbyGame;
    keyboard: boolean;
    busy: boolean;
    close: () => void;
    create: (settings: ReturnType<typeof lobbySettings>) => Promise<void>;
  } = $props();

  const desktop = new MediaQuery("min-width: 1024px");
  const Overlay = $derived(desktop.current ? Dialog : Sheet);
  const focusTarget = $derived(keyboard ? ".create-room input:checked" : ".create-room");
  const modes = { singles: "シングルス", doubles: "ダブルス" };
  const minutes = [0, 1, 3, 5, 10];
  const seconds = [0, 10, 30];

  let mode = $state<LobbyMode>("singles");
  let main = $state(5);
  let byoyomi = $state(30);
  let error = $state(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    error = false;
    try {
      await create(
        lobbySettings(game, mode, { mainMs: main * 60_000, byoyomiMs: byoyomi * 1_000 }),
      );
    } catch {
      error = true;
    }
  }
</script>

<Overlay label="ルームを作る" {focusTarget} {close}>
  <form class="create-room" tabindex="-1" onsubmit={submit}>
    <div class="heading">
      <div class="art"><GameArt game={game.id} /></div>
      <div>
        <h2>{game.name}</h2>
        <span>{game.seats}人・CPU も入れられます</span>
      </div>
    </div>
    {#if game.modes.length > 1}
      <fieldset>
        <legend>モード</legend>
        <div class="options modes">
          {#each game.modes as choice (choice)}
            <label>
              <input type="radio" name="mode" value={choice} bind:group={mode} />
              <span>{modes[choice]}</span>
            </label>
          {/each}
        </div>
        <p class="hint">
          {mode === "singles" ? "4 人がそれぞれ 1 人で戦います。" : "2 人ずつのチームで戦います。"}
        </p>
      </fieldset>
    {/if}
    <fieldset>
      <legend>持ち時間</legend>
      <div class="options">
        {#each minutes as value (value)}
          <label>
            <input
              type="radio"
              name="main"
              {value}
              bind:group={main}
              disabled={value === 0 && byoyomi === 0}
            />
            <span>{timeOptionLabel("main", value * 60_000)}</span>
          </label>
        {/each}
      </div>
    </fieldset>
    <fieldset>
      <legend>秒読み</legend>
      <div class="options">
        {#each seconds as value (value)}
          <label>
            <input
              type="radio"
              name="byoyomi"
              {value}
              bind:group={byoyomi}
              disabled={value === 0 && main === 0}
            />
            <span>{timeOptionLabel("byoyomi", value * 1_000)}</span>
          </label>
        {/each}
      </div>
    </fieldset>
    {#if error}<p role="alert">ルームを作れませんでした。</p>{/if}
    <Button type="submit" variant="primary" size="large" disabled={busy}>ルームを作る</Button>
    <Button variant="ghost" onclick={close}>閉じる</Button>
  </form>
</Overlay>

<style>
  .create-room {
    display: grid;
    gap: var(--s3);
    padding: var(--s4);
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
  .options {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  .options label {
    position: relative;
  }
  .options span {
    display: grid;
    place-items: center;
    min-width: var(--control-lg);
    min-height: var(--control-sm);
    padding-inline: var(--s2);
    border: var(--bw-badge) solid var(--c-border);
    border-radius: var(--r-button);
    font-size: var(--fs-note);
    cursor: pointer;
  }
  .options input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }
  .options input:checked + span {
    border-color: var(--c-accent);
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
    font-weight: var(--fw-strong);
  }
  .options input:focus-visible + span {
    outline: var(--bw-strong) solid var(--c-accent);
    outline-offset: var(--bw-strong);
  }
  .options input:disabled,
  .options input:disabled + span {
    cursor: default;
  }
  .options input:disabled + span {
    color: var(--c-muted);
    background: var(--c-row);
  }
  .modes {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: var(--s1);
    padding: var(--s1);
    border-radius: var(--r-button);
    background: var(--c-chip);
  }
  .modes span {
    border-color: transparent;
    font-size: var(--fs-body);
  }
  .modes input:checked + span {
    background: var(--c-surface);
    border-color: transparent;
    color: var(--c-text);
    box-shadow: var(--shadow-panel);
  }
  .hint {
    margin: var(--s1) 0 0;
    font-size: var(--fs-small);
    color: var(--c-muted);
  }
  p[role="alert"] {
    margin: 0;
    color: var(--c-danger);
    font-size: var(--fs-note);
  }
</style>
