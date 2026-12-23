<script lang="ts">
  import Button from "@tetraboard/ui/Button";
  import type { PlayerProfile } from "#lib/profile/players.ts";
  import PlayerName from "./PlayerName.svelte";
  import ResultStats from "./ResultStats.svelte";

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
  <ResultStats {rank} {people} {units} {games} champion={rank === 1} />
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
  .login {
    margin-block-start: var(--s2);
  }
  p {
    margin: 0 0 var(--s2);
  }
</style>
