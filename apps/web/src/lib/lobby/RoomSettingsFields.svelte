<script lang="ts">
  import { untrack } from "svelte";
  import ChoiceGroup from "@tetraboard/ui/ChoiceGroup";
  import Segmented from "@tetraboard/ui/Segmented";
  import { modeHints, modeLabels } from "../games/shared/mode";
  import { timeOptionLabel } from "../games/shared/time-control";
  import type { LobbyMode } from "./catalog";

  let {
    modes,
    showThreePlayerAttack,
    threePlayerAttackProhibited = $bindable(),
    defaultName,
    invalidName,
    name = $bindable(),
    mode = $bindable(),
    main = $bindable(),
    byoyomi = $bindable(),
  }: {
    modes: readonly LobbyMode[];
    showThreePlayerAttack: boolean;
    threePlayerAttackProhibited: boolean;
    defaultName?: string;
    invalidName: boolean;
    name: string;
    mode: LobbyMode;
    main: number;
    byoyomi: number;
  } = $props();
  const minutes = [...new Set([0, 1, 3, 5, 10, untrack(() => main)])].toSorted((a, b) => a - b);
  const seconds = [...new Set([0, 10, 30, untrack(() => byoyomi)])].toSorted((a, b) => a - b);
</script>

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
    20文字まで。一覧に出ます。{#if defaultName !== undefined}空にすると「{defaultName}」になります。{/if}
  </p>
{/if}
{#if modes.length > 1}
  <fieldset>
    <legend>モード</legend>
    <Segmented
      name="mode"
      options={modes.map((value) => ({ value, label: modeLabels[value] }))}
      bind:value={mode}
    />
    <p class="hint">
      {modeHints[mode]}
    </p>
  </fieldset>
{/if}
{#if showThreePlayerAttack}
  <fieldset>
    <legend>三人攻撃禁止</legend>
    <Segmented
      name="threePlayerAttackProhibited"
      options={[
        { value: "on", label: "入れる", disabled: mode === "doubles" },
        { value: "off", label: "入れない", disabled: mode === "doubles" },
      ]}
      bind:value={
        () => (threePlayerAttackProhibited ? "on" : "off"),
        (value) => (threePlayerAttackProhibited = value === "on")
      }
    />
    <p class="hint">
      {mode === "doubles"
        ? "ダブルスでは働きません。"
        : "2 人が同じ相手を攻めている間、残る 1 人はその相手を新しく攻められません。"}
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

<style>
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
