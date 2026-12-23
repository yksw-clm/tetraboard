<script lang="ts">
  import { onMount } from "svelte";
  import Button from "@tetraboard/ui/Button";
  import { observeResize } from "@tetraboard/ui/observe-resize";

  let {
    step,
    total,
    title,
    text,
    wrong,
    done,
    skip,
    next,
  }: {
    step: number;
    total: number;
    title: string;
    text: string;
    wrong: boolean;
    done: boolean;
    skip: () => void;
    next: () => void;
  } = $props();
  const final = $derived(done && step === total);
  let band: HTMLDivElement;
  let label: HTMLParagraphElement;

  function fit() {
    label.style.fontSize = "";
    let size = Number.parseFloat(getComputedStyle(label).fontSize);
    while (label.scrollHeight > label.clientHeight && size > 9) {
      size = Math.max(9, size - 0.5);
      label.style.fontSize = `${size}px`;
    }
  }
  $effect(() => {
    void text;
    fit();
  });
  onMount(() => observeResize(band, fit));
</script>

<div class="status" class:wrong bind:this={band}>
  <div class="heading">
    <span class="step">{step} / {total}</span>
    <strong>{title}</strong>
    <div class="actions">
      {#if !final}<Button variant="ghost" size="compact" onclick={skip}>飛ばす</Button>{/if}
      {#if done}
        <Button variant="primary" size="compact" onclick={next}>
          {final ? "対局を始める" : "次へ"}
        </Button>
      {/if}
    </div>
  </div>
  <p role="status" bind:this={label}>{text}</p>
</div>

<style>
  .status {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: var(--s1);
    padding: var(--s1) var(--s3);
    border: var(--bw) solid var(--c-border);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
  }
  .status.wrong {
    background: var(--c-note-bg);
  }
  .heading,
  .actions {
    display: flex;
    align-items: center;
    gap: var(--s1);
  }
  .heading {
    font-size: var(--fs-label);
  }
  .step {
    flex: none;
    background: var(--c-accent-soft);
    color: var(--c-accent-text);
    padding: var(--s1) var(--s2);
    border-radius: var(--r-pill);
    font-size: var(--fs-small);
    font-weight: var(--fw-strong);
  }
  .actions {
    margin-inline-start: auto;
    --button-compact-width: auto;
    --control: var(--control-sm);
  }
  p {
    margin: 0;
    block-size: 2lh;
    font-size: var(--fs-note);
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
  .wrong p {
    color: var(--c-note-text);
  }
  @media (max-width: 1023px) {
    .status {
      border-radius: 0;
    }
    p {
      font-size: var(--fs-label);
    }
  }
</style>
