<script lang="ts">
  import Avatar from "@tetraboard/ui/Avatar";
  import FitText from "@tetraboard/ui/FitText";
  import PremiumNameSuffix from "@tetraboard/ui/PremiumNameSuffix";
  import { avatarImage } from "#lib/profile/avatars.ts";
  import type { PlayerProfile } from "#lib/profile/players.ts";

  let { player }: { player: PlayerProfile } = $props();
</script>

<span class="player">
  <span class="avatar">
    <Avatar ringSpace premium={player.premium} {...avatarImage(player.avatar)} />
  </span>
  <span class="name">
    <FitText text={player.name} wrap />
    <PremiumNameSuffix premium={player.premium} />
  </span>
</span>

<style>
  .player {
    display: flex;
    align-items: center;
    gap: var(--s1);
    min-width: 0;
  }
  .avatar {
    display: flex;
    flex: none;
    --avatar-size: var(--tournament-avatar, var(--lobby-room-avatar));
  }
  .name {
    flex: 1;
    min-width: 0;
    line-height: 1.25;
  }
</style>
