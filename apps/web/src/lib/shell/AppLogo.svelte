<script lang="ts">
  let { select }: { select?: () => void } = $props();
</script>

<a href="/" class="logo" onclick={select}>
  <span class="mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
  TetraBoard
</a>

<style>
  .logo {
    display: inline-flex;
    align-items: center;
    gap: var(--s2);
    color: inherit;
    text-decoration: none;
    font-weight: var(--fw-strong);
    font-size: var(--fs-logo);
    letter-spacing: -0.01em;
  }
  .mark {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--bw-strong);
    padding: var(--bw-strong);
    width: var(--s6);
    height: var(--s6);
    background: var(--c-text);
    border-radius: var(--r-logo);
  }
  i {
    border-radius: 50%;
  }
  i:nth-child(1) {
    background: var(--c-logo-black);
    border: var(--bw) solid var(--c-logo-outline);
  }
  i:nth-child(2) {
    background: var(--c-surface);
  }
  i:nth-child(3) {
    background: var(--c-logo-red);
  }
  i:nth-child(4) {
    background: var(--c-logo-blue);
  }
</style>
