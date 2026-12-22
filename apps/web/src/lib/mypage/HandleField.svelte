<script lang="ts">
  import { type HandleChange, type HandleLimit } from "#lib/profile/handle-quota.ts";
  import { parseHandle } from "#lib/profile/rules.ts";
  import {
    handleLimitMessage,
    newHandleMessage,
    remainingHandleMessage,
  } from "./handle-limit-message";
  import ProfileTextField from "./ProfileTextField.svelte";

  let {
    value = $bindable(),
    current,
    change,
    limit,
    newHandle,
    now,
  }: {
    value: string;
    current: string | null;
    change: HandleChange;
    limit: HandleLimit | null;
    newHandle: string | null;
    now: number;
  } = $props();
  const id = $props.id();
  const notice = `${id}-notice`;
  const hint = `${id}-hint`;
  let focused = $state(false);
  const showHint = $derived(!limit && (focused || "error" in parseHandle(value)));
  const remaining = $derived(remainingHandleMessage(change.totalUsed));
  const choices = $derived(current ? [current, ...change.pastHandles] : change.pastHandles);
</script>

<div class="field">
  <ProfileTextField {id} label="ID" readonly={limit !== null}>
    <span aria-hidden="true">@</span>
    <input
      {id}
      type="text"
      name="handle"
      bind:value
      autocapitalize="none"
      spellcheck="false"
      readonly={limit !== null}
      onfocus={() => (focused = true)}
      onblur={() => (focused = false)}
      aria-describedby={limit ? notice : showHint ? hint : undefined}
    />
  </ProfileTextField>
  {#if limit}
    <p class="help" id={notice}>{handleLimitMessage(limit, now)}</p>
    {#if choices.length > 0}
      <p class="help">前に使った ID に戻す</p>
      <div class="choices">
        {#each choices as choice (choice)}
          <button type="button" aria-pressed={value === choice} onclick={() => (value = choice)}>
            @{choice}
          </button>
        {/each}
      </div>
    {/if}
  {:else}
    {#if showHint}<p class="help" id={hint}>半角の英小文字・数字・_ で 3〜20 文字</p>{/if}
    {#if remaining}<p class="help">{remaining}</p>{/if}
    {#if newHandle}<p class="notice">{newHandleMessage(newHandle, current, change)}</p>{/if}
  {/if}
</div>

<style>
  .field {
    display: grid;
    gap: var(--s2);
  }
  .help,
  .notice {
    margin: 0;
    font-size: var(--fs-label);
  }
  .help {
    color: var(--c-muted);
  }
  .notice {
    background: var(--c-note-bg);
    color: var(--c-note-text);
    border-radius: var(--r-chip);
    padding: var(--s2) var(--s3);
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  .choices button {
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    padding: var(--s1) var(--s2);
    background: var(--c-surface);
    color: var(--c-text);
    font: inherit;
    cursor: pointer;
  }
  .choices button[aria-pressed="true"] {
    border-color: var(--c-accent);
    background: var(--c-row);
    font-weight: var(--fw-strong);
  }
</style>
