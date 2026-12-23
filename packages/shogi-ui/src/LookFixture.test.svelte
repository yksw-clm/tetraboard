<script lang="ts">
  import Board from "./Board.svelte";
  import HandStand from "./HandStand.svelte";
  import { provideShogiLook, type ShogiLook } from "./look";

  let { look }: { look: ShogiLook } = $props();
  provideShogiLook(() => look);
</script>

<Board pieces={[{ x: 0, y: 0, kind: "pawn", angle: 0 }]} />
<HandStand slots={[{ kind: "pawn", name: "歩", count: 1 }]} />
