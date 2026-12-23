<script lang="ts">
  import Avatar from "@tetraboard/ui/Avatar";
  import type { Account } from "#lib/auth.ts";
  import { avatarImage } from "#lib/profile/avatars.ts";
  let { account }: { account: Account } = $props();
</script>

<span class:empty={account.state === "none"} class:profile={account.state !== "none"}>
  <Avatar
    ringSpace={account.state !== "none"}
    premium={account.state !== "none" && account.premium}
    {...avatarImage(account.state === "none" ? undefined : account.profile.avatar)}
  />
</span>

<style>
  span {
    display: inline-grid;
    flex: none;
    place-items: center;
  }
  span:not(.profile) :global(.avatar) {
    --avatar-size: var(--app-avatar-icon, var(--s6));
  }
  .empty :global(svg) {
    background: transparent;
    border-radius: 0;
  }
  .empty {
    width: var(--avatar-size);
    height: var(--avatar-size);
    border-radius: 50%;
    border: var(--bw-strong) dashed var(--c-empty);
    background: var(--c-surface);
  }
  .empty :global(svg) {
    color: var(--c-empty);
  }
</style>
