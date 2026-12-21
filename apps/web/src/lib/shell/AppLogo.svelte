<script lang="ts">
  import mark from "#lib/assets/brand/tetraboard-mark.svg?no-inline";

  let { select }: { select?: () => void } = $props();
</script>

<a href="/" class="logo" aria-label="TetraBoard" onclick={select}>
  <span class="mark"><img src={mark} alt="" width="28" height="28" /></span>
  <span class="wordmark" aria-hidden="true">
    <span class="tetra"></span><span class="board"></span>
  </span>
</a>

<style>
  .logo {
    --logo-gap: var(--s2);
    --logo-mark-size: 26px;
    --logo-wordmark-height: 15.2px;
    display: inline-flex;
    align-items: center;
    gap: var(--logo-gap);
    color: inherit;
    text-decoration: none;
  }
  .mark {
    display: grid;
    place-items: center;
    width: var(--s8);
    height: var(--s8);
    flex: none;
  }
  img {
    width: var(--logo-mark-size);
    height: var(--logo-mark-size);
  }
  .wordmark {
    position: relative;
    display: inline-block;
    aspect-ratio: 485 / 80;
    height: var(--logo-wordmark-height);
    flex: none;
  }
  .tetra,
  .board {
    position: absolute;
    inset: 0;
    mask-repeat: no-repeat;
    mask-size: 100% 100%;
  }
  .tetra {
    mask-image: url("#lib/assets/brand/tetraboard-wordmark-tetra.svg");
    background: var(--c-logo-tetra);
  }
  .board {
    mask-image: url("#lib/assets/brand/tetraboard-wordmark-board.svg");
    background: var(--c-logo-board);
  }
  @media (min-width: 1024px) {
    .logo {
      --logo-gap: var(--s3);
      --logo-mark-size: 28px;
      --logo-wordmark-height: var(--s5);
    }
  }
</style>
