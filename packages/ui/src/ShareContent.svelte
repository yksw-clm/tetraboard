<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import Button from "./Button.svelte";

  let {
    lead,
    url,
    text,
    note,
    xLabel = "X で募集",
    xPrimary = false,
    copyLabel = "URL をコピー",
    pending,
  }: {
    lead: string;
    url: string | null;
    text: string;
    note?: string;
    xLabel?: string;
    xPrimary?: boolean;
    copyLabel?: string;
    pending?: Snippet;
  } = $props();

  const COPY_FEEDBACK_MS = 3000;
  const xUrl = $derived(
    `https://x.com/intent/post?${new URLSearchParams({ text, url: url ?? "" })}`,
  );
  let mounted = $state(false);
  let copying = $state(false);
  let sharing = $state(false);
  let copied = $state(false);
  let failed = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const canShare = $derived(
    mounted && navigator.canShare?.({ text, url: url ?? location.origin }) === true,
  );

  onMount(() => {
    mounted = true;
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  });

  async function copy() {
    if (url === null || copying || sharing) return;
    copying = true;
    failed = false;
    copied = false;
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(url);
      if (!mounted) return;
      copied = true;
      timer = setTimeout(() => (copied = false), COPY_FEEDBACK_MS);
    } catch {
      failed = true;
    } finally {
      copying = false;
    }
  }

  async function share() {
    if (url === null || copying || sharing) return;
    sharing = true;
    failed = false;
    try {
      await navigator.share({ text, url });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) failed = true;
    } finally {
      sharing = false;
    }
  }
</script>

{#snippet xIcon()}
  <svg class="x" viewBox="0 0 24 24" aria-hidden="true">
    <path
      d="M17.8 3h3.1l-6.8 7.7L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.2-8.3L1.8 3h6.4l4.4 5.8zm-1.1 16.2h1.7L7.4 4.7H5.6z"
    />
  </svg>
{/snippet}

<p class="lead">{lead}</p>
{#if note}<p class="note">{note}</p>{/if}
<div class="preview">
  <h3>送る文</h3>
  <p>{text}</p>
  {#if url === null}{@render pending?.()}{:else}<p class="url">{url}</p>{/if}
</div>
{#if xPrimary}
  {#if url === null}
    <Button class="share-x" size="large" variant="primary" disabled>
      {@render xIcon()}{xLabel}
    </Button>
  {:else}
    <Button
      class="share-x"
      size="large"
      variant="primary"
      href={xUrl}
      target="_blank"
      rel="noopener noreferrer"
    >
      {@render xIcon()}{xLabel}
    </Button>
  {/if}
{:else}
  <Button
    class="share-copy"
    size="large"
    variant="primary"
    aria-disabled={copying || sharing}
    onclick={copy}
  >
    {copied ? "コピーしました" : copyLabel}
  </Button>
{/if}
{#if failed}
  <p role="alert">コピーできませんでした。下の URL を選んでコピーしてください。</p>
  <input aria-label="URL" value={url} readonly onfocus={(event) => event.currentTarget.select()} />
{/if}
<div class="apps" class:two-columns={canShare}>
  {#if canShare}
    <Button onclick={share} disabled={url === null || copying || sharing}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 11v9h12v-9M12 16V3m0 0-4 4m4-4 4 4" />
      </svg>
      ほかのアプリで送る
    </Button>
  {/if}
  {#if xPrimary}
    <Button onclick={copy} disabled={url === null || copying || sharing}>
      {copied ? "コピーしました" : copyLabel}
    </Button>
  {:else}
    <Button href={xUrl} target="_blank" rel="noopener noreferrer">{@render xIcon()}{xLabel}</Button>
  {/if}
</div>

<style>
  h3,
  p {
    margin: 0;
  }
  h3,
  .lead {
    color: var(--c-muted);
  }
  h3 {
    font-size: var(--fs-small);
    font-weight: var(--fw-ui);
  }
  .lead,
  .preview,
  [role="alert"] {
    font-size: var(--fs-note);
  }
  .note,
  .preview {
    border-radius: var(--r-chip);
  }
  .note {
    padding: var(--s2) var(--s3);
    background: var(--c-note-bg);
    color: var(--c-note-text);
    font-size: var(--fs-label);
  }
  .preview {
    display: grid;
    gap: var(--s1);
    padding: var(--s3);
    background: var(--c-row);
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  .url {
    color: var(--c-accent-text);
  }
  [role="alert"] {
    color: var(--c-danger);
  }
  input {
    min-width: 0;
    height: var(--control);
    padding-inline: var(--s3);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-button);
    font: inherit;
    font-size: max(var(--input-font-size-min, 0px), 1em);
    color: var(--c-text);
    background: var(--c-surface);
  }
  .apps {
    --share-icon: 18px;
    display: grid;
    gap: var(--s2);
  }
  .two-columns {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .preview ~ :global(.share-x),
  .apps :global(.button) {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--s1);
  }
  .apps :global(.button) {
    padding-inline: var(--s1);
    font-size: var(--fs-note);
  }
  svg {
    width: var(--share-icon, 18px);
    height: var(--share-icon, 18px);
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: var(--bw-strong);
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .x {
    fill: currentColor;
    stroke: none;
  }
</style>
