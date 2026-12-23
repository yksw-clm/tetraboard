<script lang="ts">
  import { graphemeLength } from "@tetraboard/realtime-api";
  import Button from "@tetraboard/ui/Button";
  import { boardLinkNote } from "./errors";
  import { BOARD_BODY_MAX } from "./text";

  let {
    value,
    onedit,
    creating = false,
    busy = false,
    disabled = false,
    error = "",
    placeholder = creating ? undefined : "返信を書く",
  }: {
    value: string;
    onedit: (value: string) => void;
    creating?: boolean;
    busy?: boolean;
    disabled?: boolean;
    error?: string;
    placeholder?: string;
  } = $props();
  const length = $derived(graphemeLength(value));
  let textarea = $state<HTMLTextAreaElement>();

  export function focus() {
    textarea?.focus();
  }

  $effect(() => {
    void value;
    if (!textarea) return;
    textarea.style.height = "";
    const border = textarea.offsetHeight - textarea.clientHeight;
    if (textarea.scrollHeight > textarea.clientHeight) {
      textarea.style.height = `${textarea.scrollHeight + border}px`;
    }
  });
</script>

{#snippet counter()}
  <span id="board-body-count" class="board-counter" class:invalid={length > BOARD_BODY_MAX}>
    {length} / {BOARD_BODY_MAX}
  </span>
{/snippet}

<div class="fields">
  {#if creating}
    <div class="controls"><label for="board-body">本文</label>{@render counter()}</div>
  {/if}
  <textarea
    class="board-field"
    id="board-body"
    bind:this={textarea}
    bind:value={() => value, onedit}
    rows={4}
    readonly={busy}
    aria-label={creating ? undefined : "返信を書く"}
    aria-invalid={length > BOARD_BODY_MAX}
    {placeholder}
    aria-describedby="board-body-count board-body-note"></textarea>
  <div class="controls">
    {#if creating}<Button href="/board">やめる</Button>{:else}{@render counter()}{/if}
    <Button
      type="submit"
      variant="primary"
      disabled={busy || disabled || !length || length > BOARD_BODY_MAX}
    >
      {creating ? "話題を作る" : "返信する"}
    </Button>
  </div>
  {#if error}<p class="board-field-error" role="alert">{error}</p>{/if}
  <p id="board-body-note">{boardLinkNote}</p>
</div>

<style>
  .fields {
    display: grid;
    gap: var(--s2);
    min-width: 0;
  }
  .controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2);
  }
  label {
    font-weight: var(--fw-strong);
  }
  p {
    font-size: var(--fs-small);
    color: var(--c-muted);
  }
</style>
