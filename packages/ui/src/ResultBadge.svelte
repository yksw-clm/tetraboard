<script lang="ts">
  let { text, tone }: { text: string; tone: "first" | "second" | "third" | "rest" } = $props();
</script>

<span class={tone}>{text}</span>

<style>
  span {
    min-width: 3.2em;
    padding: calc(var(--s1) / 2) var(--s2);
    border-radius: var(--r-chip);
    background: var(--c-chip);
    color: var(--c-chip-text);
    font-size: var(--fs-heading);
    font-weight: var(--fw-strong);
    line-height: 1.25;
    text-align: center;
  }
  .first {
    background: var(--c-note-bg);
    color: var(--c-gold-text);
  }
  .second {
    background: var(--c-result-second-bg);
    color: var(--c-result-second-text);
  }
  .third {
    background: var(--c-result-third-bg);
    color: var(--c-result-third-text);
  }
</style>
