<script lang="ts">
  import { goto } from "$app/navigation";
  import { untrack } from "svelte";
  import Button from "@tetraboard/ui/Button";
  import Dialog from "@tetraboard/ui/Dialog";
  import Sheet from "@tetraboard/ui/Sheet";
  import { MediaQuery } from "svelte/reactivity";
  import { modeHints, modeLabels as modes } from "../games/shared/mode";
  import GameArt from "../lobby/GameArt.svelte";
  import type { LobbyGame, LobbyMode } from "../lobby/catalog";

  import { practiceLevels, practiceSides, readOptions, writeOptions } from "./options";
  import { requestStart } from "./storage";

  let {
    game,
    cpuLevels,
    keyboard,
    close,
  }: {
    game: LobbyGame;
    cpuLevels: readonly unknown[];
    keyboard: boolean;
    close: () => void;
  } = $props();
  const desktop = new MediaQuery("min-width: 1024px");
  const Overlay = $derived(desktop.current ? Dialog : Sheet);
  const focusTarget = $derived(keyboard ? ".practice input:checked" : ".practice");
  const levels = $derived(
    cpuLevels.map((value, index) => ({ value, label: practiceLevels[index]?.label })),
  );
  const sideLabels = $derived(
    game.id === "shogi" ? ["おまかせ", "先手", "後手"] : ["おまかせ", "黒（先手）", "白（後手）"],
  );
  const initial = untrack(() => readOptions(game, cpuLevels));
  let level = $state(initial.level);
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

<Overlay label="CPU と練習" {focusTarget} {close}>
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
      <div class="options segmented">
        {#each levels as choice (choice.value)}
          <label>
            <input type="radio" name="level" value={choice.value} bind:group={level} />
            <span>{choice.label}</span>
          </label>
        {/each}
      </div>
    </fieldset>
    {#if game.modes.length > 1}
      <fieldset>
        <legend>モード</legend>
        <div class="options segmented two">
          {#each game.modes as choice (choice)}
            <label>
              <input type="radio" name="mode" value={choice} bind:group={mode} />
              <span>{modes[choice]}</span>
            </label>
          {/each}
        </div>
        <p class="hint">{modeHints[mode]} 席はおまかせで決まります。</p>
      </fieldset>
    {:else}
      <fieldset>
        <legend>手番</legend>
        <div class="options segmented">
          {#each practiceSides as choice, index (choice)}
            <label>
              <input type="radio" name="side" value={choice} bind:group={side} />
              <span>{sideLabels[index]}</span>
            </label>
          {/each}
        </div>
      </fieldset>
    {/if}
    <p class="clock">持ち時間 10分・秒読み 30秒</p>
    <Button type="submit" variant="primary" size="large" disabled={busy}>対局を始める</Button>
    <Button variant="ghost" onclick={close}>閉じる</Button>
    {#if failed}<p role="alert" class="hint">練習対局を開けませんでした。</p>{/if}
  </form>
</Overlay>

<style>
  .practice {
    display: grid;
    gap: var(--s3);
    padding: var(--s4);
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
  .options input:focus-visible + span {
    outline: var(--bw-strong) solid var(--c-accent);
  }
  .segmented {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--s1);
    padding: var(--s1);
    border-radius: var(--r-button);
    background: var(--c-chip);
  }
  .segmented.two {
    grid-template-columns: repeat(2, 1fr);
  }
  .segmented span {
    border-color: transparent;
    font-size: var(--fs-body);
  }
  .segmented input:checked + span {
    background: var(--c-surface);
    border-color: transparent;
    color: var(--c-text);
    box-shadow: var(--shadow-panel);
    font-weight: var(--fw-strong);
  }
  .hint {
    margin: var(--s1) 0 0;
    font-size: var(--fs-small);
    color: var(--c-muted);
  }
</style>
