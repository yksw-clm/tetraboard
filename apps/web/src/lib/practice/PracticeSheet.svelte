<script lang="ts">
  import { goto } from "$app/navigation";
  import { untrack } from "svelte";
  import SheetActions from "@tetraboard/ui/SheetActions";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import Segmented from "@tetraboard/ui/Segmented";
  import Sheet from "@tetraboard/ui/Sheet";
  import { MediaQuery } from "svelte/reactivity";
  import { modeHints, modeLabels as modes } from "../games/shared/mode";
  import { timeOptionLabel } from "../games/shared/time-control.ts";
  import GameArt from "../lobby/GameArt.svelte";
  import type { LobbyGame, LobbyMode } from "../lobby/catalog";

  import { practiceLevels, practiceTimeControl, readOptions, writeOptions } from "./options";
  import { requestStart } from "./storage";

  let {
    game,
    keyboard,
    close,
  }: {
    game: LobbyGame;
    keyboard: boolean;
    close: () => void;
  } = $props();
  const desktop = new MediaQuery("min-width: 1024px");
  const Overlay = $derived(desktop.current ? Dialog : Sheet);
  const focusTarget = $derived(keyboard ? ".practice input:checked" : ".practice");
  const levels = $derived(practiceLevels(game));
  const sides = $derived(
    "sides" in game.practice
      ? ([
          ["random", "おまかせ"],
          ["first", game.practice.sides.first],
          ["second", game.practice.sides.second],
        ] as const)
      : undefined,
  );
  const initial = untrack(() => readOptions(game));
  let level = $state(
    untrack(
      () =>
        game.practice.levels.find((choice) => choice === initial.level) ?? game.practice.levels[0],
    ),
  );
  let side = $state(initial.side);
  let mode = $state<LobbyMode>(initial.mode);
  let busy = $state(false);
  let failed = $state(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    failed = false;
    const options = { level, side, mode };
    writeOptions(game.id, options);
    requestStart(game.id, options);
    try {
      await goto(`/games/${game.id}/practice`);
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  }
</script>

<Overlay {busy} label="CPU と練習" {focusTarget} {close}>
  <form class="practice" tabindex="-1" onsubmit={submit}>
    <div class="heading">
      <div class="art"><GameArt game={game.id} /></div>
      <div>
        <h2>{game.name}</h2>
        <span>このブラウザの中で CPU と指します。記録は残りません。</span>
      </div>
    </div>
    <fieldset>
      <legend>CPU の強さ</legend>
      <Segmented
        name="level"
        options={levels.map(({ level: value, label }) => ({ value, label }))}
        bind:value={level}
      />
    </fieldset>
    {#if game.modes.length > 1}
      <fieldset>
        <legend>モード</legend>
        <Segmented
          name="mode"
          options={game.modes.map((value) => ({ value, label: modes[value] }))}
          bind:value={mode}
        />
        <p class="hint">{modeHints[mode]}席はおまかせで決まります。</p>
      </fieldset>
    {:else if sides}
      <fieldset>
        <legend>手番</legend>
        <Segmented
          name="side"
          options={sides.map(([value, label]) => ({ value, label }))}
          bind:value={side}
        />
      </fieldset>
    {/if}
    <p class="clock">
      持ち時間 {timeOptionLabel("main", practiceTimeControl.mainMs)}・秒読み {timeOptionLabel(
        "byoyomi",
        practiceTimeControl.byoyomiMs,
      )}
    </p>
    {#if failed}<p role="alert" class="hint">練習対局を開けませんでした。</p>{/if}
    <SheetActions>
      <Button type="submit" variant="primary" size="large" disabled={busy}>対局を始める</Button>
      <Button variant="ghost" onclick={close} disabled={busy}>閉じる</Button>
    </SheetActions>
  </form>
</Overlay>

<style>
  .practice {
    display: grid;
    gap: var(--s3);
    padding: var(--s4);
    /* フォームも左右に余白を持つので、ボタンの行はダイアログの余白とあわせて 2 つ分はみ出す。 */
    --sheet-actions-bleed: calc(2 * var(--s4));
  }
  @media (max-width: 1023px) {
    .practice {
      padding-block: 0;
    }
  }
  .practice:focus {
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
  .heading span,
  .clock {
    color: var(--c-muted);
    font-size: var(--fs-label);
  }
  .clock {
    margin: 0;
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
  .hint {
    margin: var(--s1) 0 0;
    font-size: var(--fs-small);
    color: var(--c-muted);
  }
</style>
