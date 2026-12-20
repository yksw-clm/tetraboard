<script lang="ts">
  import RoomCard from "./RoomCard.svelte";
  import type { OpenRoom } from "./open-rooms";

  let { rooms, showGame = false }: { rooms: OpenRoom[]; showGame?: boolean } = $props();
</script>

<ul role="list">
  {#each rooms as room (room.roomId)}
    <li><RoomCard {room} {showGame} /></li>
  {/each}
</ul>

<style>
  ul {
    display: grid;
    gap: var(--s2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  @media (min-width: 1024px) {
    ul {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--s3);
    }
  }
</style>
