<script lang="ts">
  import GoBoard from "./GoBoard.svelte";
  import StoneBadge from "./StoneBadge.svelte";
  import { provideStoneLook, stoneLook } from "./look";

  let { id }: { id: string } = $props();
  provideStoneLook(() => stoneLook("gomoku", id));
  const lastMove = { x: 4, y: 4 };
</script>

<GoBoard size={9} stones={[{ ...lastMove, color: "white" }]} highlights={[lastMove]} {lastMove} />
<StoneBadge color="white" />
