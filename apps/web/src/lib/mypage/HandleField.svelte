<script lang="ts">
  import {
    HANDLE_TOTAL_LIMIT,
    HANDLE_WINDOW_DAYS,
    remainingHandleChanges,
    type HandleChange,
    type HandleLimit,
  } from "#lib/profile/handle-quota.ts";
  import { handleLimitMessage, windowRule } from "./handle-limit-message";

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
  const remaining = $derived(remainingHandleChanges(change.totalUsed));
  const choices = $derived(current ? [current, ...change.pastHandles] : change.pastHandles);
</script>

<div class="field">
  <label for={id}>ID</label>
  <div class="handle" class:limited={limit !== null} data-focus-ring>
    <span aria-hidden="true">@</span>
    <input
      {id}
      type="text"
      name="handle"
      bind:value
      autocapitalize="none"
      spellcheck="false"
      readonly={limit !== null}
      aria-describedby={limit ? notice : hint}
    />
  </div>
  {#if limit}
    <div class="notice">
      <p id={notice}>{handleLimitMessage(limit, now)}</p>
      {#if choices.length > 0}
        <p>前に使った ID に戻す</p>
        <div class="choices">
          {#each choices as choice (choice)}
            <button type="button" aria-pressed={value === choice} onclick={() => (value = choice)}>
              @{choice}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {:else}
    <div class="hint" id={hint}>
      <p>半角の英小文字・数字・_ で 3〜20 文字</p>
      {#if remaining >= 1 && remaining <= 3}
        <p>新しい ID に変えられるのは、全部であと {remaining} 回です。</p>
      {/if}
      {#if newHandle}
        <p class="notice">
          @{newHandle} は新しい ID です。{windowRule}、全部で {HANDLE_TOTAL_LIMIT}
          回までです。この {HANDLE_WINDOW_DAYS} 日で {change.windowUsed + 1} 回目、全部で {change.totalUsed +
            1}
          回目になります。{current
            ? "前の ID はほかの人には使えないまま残り、あなたはいつでも戻せます。"
            : "一度使った ID は、ほかの人には使えなくなります。"}
        </p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .field,
  .hint,
  .notice {
    display: grid;
    gap: var(--s2);
  }
  .hint {
    color: var(--c-muted);
  }
  .hint,
  .notice {
    font-size: var(--fs-label);
  }
  .notice {
    background: var(--c-note-bg);
    color: var(--c-note-text);
    border-radius: var(--r-button);
    padding: var(--s2);
  }
  p {
    margin: 0;
  }
  .handle {
    display: flex;
    align-items: center;
    gap: var(--s1);
    height: var(--control);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    padding-inline: var(--s2);
    background: var(--c-surface);
    color: var(--c-muted);
  }
  input {
    width: 100%;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: none;
    background: inherit;
    color: var(--c-text);
    font: inherit;
  }
  .limited {
    background: var(--c-row);
  }
  .limited input {
    color: inherit;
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
