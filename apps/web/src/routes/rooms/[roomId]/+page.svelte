<script lang="ts">
  import { page } from "$app/state";
  import RoomView from "#lib/room/RoomView.svelte";
</script>

{#key page.params.roomId}
  <RoomView roomId={page.params.roomId ?? ""} />
{/key}
