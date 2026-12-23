<script lang="ts">
  import FitText from "@tetraboard/ui/FitText";
  import Trophy from "@tetraboard/ui/Trophy";

  let {
    gameId,
    leader,
    winLabel,
  }: { gameId: string; winLabel: string; leader: { name: string; wins: number } | null } = $props();
</script>

<a href={`/games/${gameId}/ranking`}>
  <span class="icon"><Trophy /></span>
  <span class="caption">
    <strong>ランキング</strong>
    {#if leader}
      <small class="period">今月の{winLabel}</small>
      <span class="leader">
        <span>1位</span>
        <span class="name"><FitText text={leader.name} wrap /></span>
        <span class="count">{leader.wins}回</span>
      </span>
    {/if}
  </span>
  <span class="chevron" aria-hidden="true">›</span>
</a>

<style>
  a {
    display: flex;
    align-items: center;
    gap: var(--s3);
    padding: var(--s3) var(--s4);
    border-radius: var(--r-panel);
    background: var(--c-surface);
    box-shadow: var(--shadow-panel);
    color: inherit;
    text-decoration: none;
  }
  @media (hover: hover) and (pointer: fine) {
    a:hover strong {
      text-decoration: underline;
    }
  }
  .icon {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--control);
    height: var(--control);
    border-radius: var(--r-pill);
    background: var(--c-note-bg);
    --trophy-size: var(--fs-lobby-game);
  }
  .caption {
    flex: 1;
    min-width: 0;
  }
  .leader {
    display: flex;
    align-items: baseline;
    gap: var(--s1);
    color: var(--c-muted);
    font-size: var(--fs-note);
  }
  .leader > :not(.name) {
    flex: none;
    white-space: nowrap;
  }
  .name {
    min-width: 0;
    --fit-base: var(--fs-note);
  }
  .period {
    margin-inline-start: var(--s2);
    color: var(--c-muted);
    font-size: var(--fs-small);
  }
  .count {
    font-variant-numeric: tabular-nums;
  }
  .chevron {
    color: var(--c-muted);
    font-size: var(--fs-lobby-title);
  }
</style>
