<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import Trophy from "@tetraboard/ui/Trophy";
  import type { PlayerProfile } from "#lib/profile/players.ts";
  import PlayerName from "./PlayerName.svelte";
  import { pointsLabel } from "./display.ts";

  let {
    player,
    rank,
    people,
    units,
    games,
    guest,
  }: {
    player: PlayerProfile;
    rank: number;
    people: number;
    units: number;
    games: number;
    guest?: boolean;
  } = $props();
</script>

<section class="card" aria-label="自分の成績">
  <div class="name"><PlayerName {player} /></div>
  <div class="stats">
    {#if rank === 1}
      <div class="winner"><Trophy /><strong>優勝</strong></div>
    {:else}
      <div>
        <div><strong>{rank}</strong><small>位</small></div>
        <small>{people}人中</small>
      </div>
    {/if}
    <div><div><strong>{pointsLabel(units)}</strong><small>点</small></div></div>
    <div><div><strong>{games}</strong><small>局</small></div></div>
  </div>
  {#if rank === 1 && guest}
    <div class="login">
      <p>ログインすると、この優勝を記録に残せます。</p>
      <Button href="/login" variant="primary">ログインする</Button>
    </div>
  {/if}
</section>

<style>
  .card {
    padding: var(--s3);
    border-radius: var(--r-panel);
    background: var(--c-own);
    box-shadow: var(--shadow-panel);
  }
  .name {
    font-weight: var(--fw-strong);
  }
  .stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    margin-block-start: var(--s2);
    padding: var(--s2) var(--s3);
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .stats > div {
    display: grid;
    align-content: center;
  }
  .stats > div + div {
    border-inline-start: var(--bw) solid var(--c-border);
  }
  strong {
    font-size: var(--fs-lobby-title);
  }
  small {
    font-size: var(--fs-small);
  }
  .stats > .winner {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--s2);
    --trophy-size: var(--fs-count);
  }
  .login {
    margin-block-start: var(--s2);
  }
  p {
    margin: 0 0 var(--s2);
  }
</style>
